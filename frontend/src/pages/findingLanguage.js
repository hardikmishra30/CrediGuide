// Previously saved reports contain the original sentences, often with only an
// evidence path. Translate known wording without guessing missing field values.
const olderWording = new Map([
  ['Use the latest statement to check the next amount due and its due date.', 'Check your latest statement to see whether anything is due and, if so, when.'],
  ['Reported revolving utilisation', 'How much of your credit limit you used'],
  ['Reported account amounts', 'What the report says you owe'],
  ['Reported arrears exceed the reported balance.', 'The amount marked past due is higher than the total balance shown.'],
  ['The report lists a positive overdue amount on this account.', 'The report says some money was still due after the payment deadline.'],
  ['Ask the lender for the current arrears and check recent payments against that figure.', 'Check your recent payments. Ask the lender how much, if anything, is still past due.'],
  ['Cannot calculate utilisation', 'Credit limit use is unclear'],
  ['Positive DPD was reported for an earlier month.', 'The report shows a late payment in an earlier month.'],
  ['Positive DPD was reported for the report month.', 'The report shows a late payment in the report month.'],
  ['Check the payment dates and current arrears separately.', 'Check the payment date on your statement. Check separately whether anything is still past due.'],
  ['Missing or conflicting payment evidence.', "The payment details are missing or don't match. We can't tell if the payment was late."],
  ['Reconcile the monthly entries before interpreting their DPD.', 'Ask the lender which entry to use for that month.'],
  ['Payment timing for this month cannot be attributed to a single record.', 'There is more than one payment entry for this account and month.'],
  ['The status indicates arrears but the overdue amount is reported as zero.', 'The account is marked past due, but the amount past due is zero.'],
  ['The account is reported as settled.', 'The account is marked settled: the lender accepted less than the full amount owed.'],
  ['The account is reported as written off.', 'The account is marked written off: the lender recorded a loss. This label alone does not tell you what you owe.'],
  ['Verify the source report before drawing conclusions.', 'Check this detail in your original report.'],
  ['Report data needs verification', 'A report detail needs checking'],
  ['Recent dated enquiries', 'Recent checks of your credit report'],
  ['Check the limit and outstanding balance on the statement for the same period.', 'Check the limit and the amount you owe on the same statement.'],
  ['Verify the account timeline before interpreting its status.', 'Check when the account was opened and closed on your statements.'],
  ['Confirm both figures and their effective dates with the lender.', 'Ask the lender to check both amounts and the date each was recorded.'],
  ['Check the reported month, payment status and days past due against the statement.', "Compare that month's payment details with your statement."],
  ['Unclassified account status', 'Account status needs checking'],
  ['Overdue label needs verification', "Two details don't match"],
  ['Match the dated checks with applications you recognise; ask the lender about unfamiliar entries.', "Match the checks with your applications. Ask the lender about any you don't recognise."],
  ['Check any expected enquiries against the report date and the period reviewed.', 'If you expected a credit check, see if its date falls in this period.'],
  ['Span from the earliest usable opening date in this report.', 'This shows how far back the accounts with known opening dates go.'],
  ['No supported status was supplied.', "The account status was missing or couldn't be read."],
])

function plainText(text) {
  if (!text) return text
  if (olderWording.has(text)) return olderWording.get(text)
  return text
    .replace(/^The balance-to-limit ratio is (high|intermediate|low) under local guidance thresholds, not bureau scoring rules\.$/,
      'The share of your credit limit used is in our $1 range.')
    .replace(/^(\d+) dated enquiry entries fall between (.*?) and (.*?), inclusive\./,
      'Lender credit checks listed from $2 to $3: $1.')
}

export function displayFinding(finding) {
  return { ...finding, title: plainText(finding.title), description: plainText(finding.description),
    recommendation: plainText(finding.recommendation) }
}

export function priorityLabel(level) {
  return { critical: 'Highest priority', high: 'High priority', medium: 'Medium priority', low: 'Low priority' }[level]
    ?? 'Priority not provided'
}
