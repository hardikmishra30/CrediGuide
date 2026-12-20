const messages = {
  unsupported_format: "We can't read this layout yet. Choose a CrediGuide sample PDF.",
  unknown_bureau: "We couldn't tell who issued this report. Choose a CrediGuide sample PDF.",
  ambiguous_bureau: "This file names different report providers. We can't tell which one to use.",
  encrypted_pdf: "We can't read a locked PDF. Choose an unlocked sample.",
  text_free_pdf: 'This PDF has a page without readable text. Scanned reports are not supported.',
  unreadable_pdf: 'This file could not be read as a PDF.',
  invalid_report_data: "We couldn't read the report details reliably. Choose the original sample PDF.",
  pdf_too_large: 'The PDF exceeds the file size or page limit.',
  empty_pdf: 'This PDF is empty.',
  expected_pdf: 'Choose a PDF document.',
  analysis_timeout: 'Analysis timed out. Please try again.',
  analysis_unavailable: 'The analysis service is unavailable. Please try again.',
  upload_not_allowed: 'Open the local CrediGuide site to upload a report.',
  account_inactive: 'This account cannot access reports.',
  report_not_found: 'Saved report not found.',
  report_service_unavailable: 'Saved reports are temporarily unavailable. Check your report history before submitting again.',
  user_service_unavailable: 'Account access is temporarily unavailable.',
}

export const signInRequired = 'Please sign in again to analyse your report.'

async function request(path, getToken, signal, form) {
  const token = await getToken({ skipCache: true }).catch(() => null)
  signal.throwIfAborted()
  if (!token) throw new Error(signInRequired)
  const url = new URL(path, import.meta.env?.VITE_API_BASE_URL || 'http://127.0.0.1:3000')
  let response
  try {
    response = await fetch(url, {
      method: form ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` },
      body: form, signal, cache: 'no-store', redirect: 'error',
    })
  } catch {
    throw new Error('Could not reach CrediGuide. Check the connection and try again.')
  }
  if (response.status === 401) throw new Error(signInRequired)
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const code = result?.error?.code
    throw new Error(Object.hasOwn(messages, code) ? messages[code] : 'The report request could not be completed.')
  }
  return result
}

export async function analyzeReport(file, { save, explain }, signal, getToken) {
  const form = new FormData()
  form.append('file', file, 'report.pdf')
  let path = '/api/reports'
  if (!save) path += '/analyze-pdf' + (explain ? '?explain_findings=true' : '')
  const result = await request(path, getToken, signal, form)
  if (!Array.isArray(result?.findings) || (save && !result.report_id)) throw new Error('Unexpected analysis response.')
  return result
}

export async function loadSavedReports(reportId, getToken, signal) {
  const path = reportId ? `/api/reports/${encodeURIComponent(reportId)}` : '/api/reports'
  const data = await request(path, getToken, signal)
  if (reportId ? data?.report_id !== reportId || !Array.isArray(data?.findings) : !Array.isArray(data?.reports)) {
    throw new Error('Unexpected saved report response.')
  }
  return data
}
