import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChecklist, buildImprovementPlan } from '../src/pages/improvementPlan.js'
import { displayFinding, priorityLabel } from '../src/pages/findingLanguage.js'

const arrears = { finding_code: 'REPORTED_ARREARS', category: 'outstanding_balances', severity: 'high',
  description: 'The report lists a positive overdue amount on this account.',
  recommendation: 'Ask the lender for the current arrears and check recent payments against that figure.' }

test('older saved wording stays grounded when only an evidence path survives', () => {
  const saved = { ...arrears, finding_code: 'HISTORICAL_DELAY', severity: 'medium',
    description: 'Positive DPD was reported for an earlier month.',
    recommendation: 'Check the payment dates and current arrears separately.',
    evidence: { path: 'credit_accounts[1].payment_records[2]' } }
  const display = displayFinding(saved)
  assert.equal(display.description, 'The report shows a late payment in an earlier month.')
  assert.equal(display.evidence, saved.evidence)
  assert.equal(priorityLabel(display.severity), 'Medium priority')
  const { other: [priority] } = buildImprovementPlan([display])
  assert.match(priority.why, /does not tell you what you owe today/)
  assert.equal(priority.step, display.recommendation)
  assert.equal(saved.description, 'Positive DPD was reported for an earlier month.')
})

test('prioritises by finding severity and consolidates repeated next steps without changing the findings', () => {
  const utilisation = { finding_code: 'UTILISATION_HIGH', category: 'utilisation', severity: 'medium',
    description: 'The balance-to-limit ratio is high under local guidance thresholds, not bureau scoring rules.',
    recommendation: 'Compare the balance with the available limit before planning new spending.' }
  const findings = [utilisation, arrears, { ...arrears, evidence: { path: 'credit_accounts[1]' } }]
  const original = structuredClone(findings)
  const { high, other, verification } = buildImprovementPlan(findings)
  assert.deepEqual(high.map(action => action.step), [arrears.recommendation])
  assert.deepEqual([...high[0].reasons], [arrears.description])
  assert.deepEqual(other.map(action => action.step), [utilisation.recommendation])
  assert.equal(other[0].severity, 'medium')
  assert.deepEqual(verification, [])
  assert.deepEqual(findings, original)
})

test('missing data stays in verification even with only saved evidence or a high severity', () => {
  const missing = { finding_code: 'INCOMPLETE_OR_INVALID_DATA', category: 'data_quality', severity: 'low',
    evidence: { path: 'report_date' }, description: 'The report did not supply report date.',
    recommendation: 'Verify the source report before drawing conclusions.' }
  const balance = { ...arrears, finding_code: 'REPORTED_BALANCE', severity: 'low',
    description: 'A balance is listed, but the report does not say how much is overdue.',
    recommendation: 'Check the amount due and due date on your statement before treating any balance as late.' }
  const status = { ...missing, finding_code: 'STATUS_UNAVAILABLE', severity: 'high', description: 'No supported status was supplied.',
    recommendation: 'Confirm the status with the lender.' }
  const plan = buildImprovementPlan([missing, balance, status])
  assert.deepEqual(plan.high, [])
  assert.deepEqual(plan.other, [])
  assert.deepEqual(plan.verification.map(action => action.title), [
    'Confirm the account status with your lender', 'Check the report date', 'Check what your statement says is due',
  ])
  assert.deepEqual(buildImprovementPlan([{ ...missing, evidence: { path: 'report_date', report_date: null } }, balance, status]), plan)
})

test('empty, purely descriptive or recommendation-free findings do not manufacture an action', () => {
  const empty = { high: [], other: [], verification: [] }
  assert.deepEqual(buildImprovementPlan([]), empty)
  assert.deepEqual(buildImprovementPlan([{ ...arrears, finding_code: 'OBSERVED_HISTORY_LENGTH' },
    { ...arrears, recommendation: null }]), empty)
})

test('one checklist task per purpose, with questions scoped to the right accounts', () => {
  const finding = (code, index, recommendation, category = 'payment_history') => ({
    ...arrears, finding_code: code, category, recommendation, evidence: { path: `credit_accounts[${index}]` },
  })
  const tasks = buildChecklist(buildImprovementPlan([
    finding('REPORTED_ARREARS', 2, 'Check what is overdue.'),
    finding('HISTORICAL_DELAY', 3, 'Check when you paid.'),
    finding('CURRENT_PERIOD_DELAY', 6, 'Compare payment dates.'),
    finding('REPORTED_BALANCE', 4, 'Check the due date.'),
    finding('REPORTED_MISSED_PAYMENT', 7, 'Find your receipt.'),
    finding('UTILISATION_HIGH', 0, 'Review spending.', 'utilisation'),
    finding('UTILISATION_UNAVAILABLE', 4, 'Find the missing limit.', 'data_quality'),
    { ...arrears, finding_code: 'MULTIPLE_RECENT_ENQUIRIES', recommendation: 'Match the checks to applications.' },
    finding('DUPLICATE_PAYMENT_PERIOD', 2, 'Ask which entry to use.', 'data_quality'),
  ]))
  assert.equal(tasks.length, 4)
  const payments = [...tasks[0].details.values()]
  assert.deepEqual(payments.map(d => [d.label, [...d.accounts]]), [
    ['Improvement', [3]], ['Improvement', [4, 7]], ['Improvement', [8]], ['Needs checking', [5]],
  ])
  assert.match(payments[2].instruction, /marked as missed/)
  assert.deepEqual([...tasks[1].details.values()].map(d => [d.label, [...d.accounts]]),
    [['Improvement', [1]], ['Needs checking', [5]]])
  assert.deepEqual(tasks.slice(2).flatMap(task => [...task.details.values()].map(d => d.instruction)),
    ['Match the checks to applications.', 'Ask which entry to use.'])
  assert.deepEqual(buildChecklist(buildImprovementPlan([])), [])
})
