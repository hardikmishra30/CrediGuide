import { aiServiceBaseUrl } from '../config/env.js'

const allowedErrors = new Map([
  [413, ['pdf_too_large']],
  [415, ['expected_multipart', 'expected_pdf']],
  [422, ['empty_pdf', 'encrypted_pdf', 'unreadable_pdf', 'text_free_pdf', 'unknown_bureau',
    'ambiguous_bureau', 'unsupported_format', 'invalid_report_data', 'expected_file', 'invalid_multipart']],
])

const categories = new Set(['utilisation', 'payment_history', 'outstanding_balances', 'credit_enquiries',
  'account_status', 'credit_history', 'data_quality'])

function savedResult(body) {
  const date = body?.report_date
  if (body?.source !== 'synthetic_fixture' || (date !== null &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toISOString().slice(0, 10) !== date))) return null
  if (typeof body.ruleset_version !== 'string' || !body.ruleset_version.trim() || body.ruleset_version.length > 100 ||
      !Array.isArray(body.findings) || body.findings.length > 1000) return null
  const findings = []
  for (const f of body.findings) {
    if (!categories.has(f?.category) || !['low', 'medium', 'high', 'critical'].includes(f.severity) ||
        ![f.finding_code, f.title, f.description, f.recommendation].every(s => typeof s === 'string' && s.trim() && s.length <= 2048) ||
        typeof f.evidence?.path !== 'string' || !/^[a-z_][a-z0-9_.[\]]{0,127}$/.test(f.evidence.path)) return null
    const { finding_code, category, severity, title, description, recommendation } = f
    findings.push({ finding_code, category, severity, title, description, recommendation, evidence: { path: f.evidence.path } })
  }
  return { source: body.source, report_date: date, ruleset_version: body.ruleset_version, findings }
}

export async function analyzePdf(buffer, explain, disconnect, forSave = false) {
  const url = new URL(forSave ? '/api/v1/analyze-pdf/for-save' : '/api/v1/analyze-pdf', aiServiceBaseUrl)
  if (explain) url.searchParams.set('explain_findings', 'true')
  const form = new FormData()
  form.append('file', new Blob([buffer], { type: 'application/pdf' }), 'report.pdf')
  const timeout = AbortSignal.timeout(30_000)
  try {
    const response = await fetch(url, {
      method: 'POST', body: form, redirect: 'error', signal: AbortSignal.any([disconnect, timeout]),
    })
    const body = await response.json()
    if (!response.ok) {
      const code = body?.detail?.code
      if (allowedErrors.get(response.status)?.includes(code)) {
        return { status: response.status, body: { error: { code } } }
      }
    } else if (forSave) {
      const result = savedResult(body)
      if (result) return { status: 200, body: result }
    } else if (typeof body?.ruleset_version === 'string' && Array.isArray(body.findings)) {
      const result = { ruleset_version: body.ruleset_version, findings: body.findings }
      if (explain && ['available', 'unavailable', 'not_configured'].includes(body.explanation_status)
          && Array.isArray(body.explanations)) {
        result.explanation_status = body.explanation_status
        result.explanations = body.explanations
      }
      return { status: 200, body: result }
    }
  } catch { /* Provider diagnostics and bodies are private. */ }
  return timeout.aborted
    ? { status: 504, body: { error: { code: 'analysis_timeout' } } }
    : { status: 502, body: { error: { code: 'analysis_unavailable' } } }
}
