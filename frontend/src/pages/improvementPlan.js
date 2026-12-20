const paymentDates = ['Check when you paid', 'A late payment in the past does not tell you what you owe today.']
const accountStatus = ['Check how the lender lists your account', 'Your latest statement may show a change since the report was made.']
const priorityDetails = new Map([
  ['REPORTED_ARREARS', ['Check what was past due', 'A recent payment may not show up in this report yet.']],
  ['UTILISATION_HIGH', ['Check how much of your credit limit you used', 'Your credit limit is the most the lender lets you borrow. Using a large share leaves less room for new spending.']],
  ['REPORTED_MISSED_PAYMENT', ['Check the payment marked as missed', 'Your receipt can help you tell whether you missed the payment or the report needs correcting.']],
  ['CURRENT_PERIOD_DELAY', paymentDates],
  ['HISTORICAL_DELAY', paymentDates],
  ['ACCOUNT_OVERDUE', accountStatus],
  ['ACCOUNT_WRITTEN_OFF', accountStatus],
])

const verificationTitles = new Map([
  ['STATUS_UNAVAILABLE', 'Confirm the account status with your lender'],
  ['UTILISATION_UNAVAILABLE', 'Check your statement balance and limit'],
  ['REPORTED_BALANCE', 'Check what your statement says is due'],
  ['VERIFY_ACCOUNT', 'Verify the unfamiliar account'],
  ['MULTIPLE_RECENT_ENQUIRIES', 'Match lender credit checks to your applications'],
  ['BALANCE_CONFLICT', 'Confirm the balance and overdue amount'],
  ['PAYMENT_UNRELIABLE', 'Verify the payment record'],
  ['DUPLICATE_PAYMENT_PERIOD', 'Check repeated entries for the same month'],
])

const severityRank = new Map([['critical', 4], ['high', 3], ['medium', 2], ['low', 1]])

// A single statement review can answer several questions. Keep each question
// tied to its own accounts rather than applying every observation to all of them.
const paymentTask = 'Review payments on your statements'
const limitTask = 'Compare your balance with your credit limit'
const paymentDatesStep = 'Match the payment dates to your receipts. Check separately if anything is still past due.'
const checklistPurposes = new Map([
  ['REPORTED_ARREARS', [paymentTask, 'Check recent payments and ask the lender what is still past due.']],
  ['CURRENT_PERIOD_DELAY', [paymentTask, paymentDatesStep]],
  ['HISTORICAL_DELAY', [paymentTask, paymentDatesStep]],
  ['REPORTED_MISSED_PAYMENT', [paymentTask, 'Compare the payment marked as missed with your receipt. Ask the lender if they do not match.']],
  ['REPORTED_BALANCE', [paymentTask, 'Check whether anything is due and, if so, when. A balance alone does not mean a payment is late.']],
  ['PAYMENT_UNRELIABLE', [paymentTask, 'Check the unclear monthly payment entry against your statement.']],
  ['UTILISATION_HIGH', [limitTask, 'Check how much of the limit is in use before planning new spending.']],
  ['UTILISATION_UNAVAILABLE', [limitTask, 'Look up the balance and limit on the same statement so you can compare them.']],
])

export function buildImprovementPlan(findings) {
  const groups = { high: [], other: [], verification: [] }
  const actions = new Map()
  // Highest severity first, so a shared next step is listed once at its highest supported priority.
  const sorted = [...findings].sort((a, b) => (severityRank.get(b.severity) ?? 0) - (severityRank.get(a.severity) ?? 0))
  for (const finding of sorted) {
    const code = finding.finding_code
    const [priorityTitle, why] = priorityDetails.get(code) ?? []
    let title = priorityTitle
    let group = ['critical', 'high'].includes(finding.severity) ? 'high' : 'other'
    let step = finding.recommendation?.trim()
    if (!step || !finding.description) continue
    if (!title || finding.category === 'data_quality') {
      group = 'verification'
      title = verificationTitles.get(code)
      if (!title && finding.category !== 'data_quality') continue
      title ??= 'Check the details in your original report'
      if (code === 'INCOMPLETE_OR_INVALID_DATA' && finding.evidence?.path === 'report_date') {
        title = 'Check the report date'
        step = 'Look for the issue date on your original report.'
      }
    }
    const [task, instruction] = checklistPurposes.get(code) ?? [title, step]
    const key = JSON.stringify([group === 'verification', task, step.toLowerCase().replace(/\s+/g, ' ')])
    let action = actions.get(key)
    if (!action) {
      action = { title, step, why, severity: finding.severity, reasons: new Set(), task, instruction, accounts: new Set() }
      actions.set(key, action)
      groups[group].push(action)
    }
    action.reasons.add(finding.description)
    const account = /^credit_accounts\[(\d+)\](?:\.|$)/.exec(finding.evidence?.path)
    if (account) action.accounts.add(Number(account[1]) + 1)
  }
  return groups
}

export function buildChecklist({ high, other, verification }) {
  const tasks = new Map()
  for (const [label, actions] of [['Improvement', [...high, ...other]], ['Needs checking', verification]]) {
    for (const action of actions) {
      let task = tasks.get(action.task)
      if (!task) {
        task = { title: action.task, details: new Map() }
        tasks.set(action.task, task)
      }
      const key = `${label}: ${action.instruction}`
      if (!task.details.has(key)) task.details.set(key, { label, instruction: action.instruction, accounts: new Set() })
      for (const account of action.accounts) task.details.get(key).accounts.add(account)
    }
  }
  return [...tasks.values()]
}
