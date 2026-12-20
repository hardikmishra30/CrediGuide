export async function validateReport(file) {
  if (!file.size) return 'This file is empty. Choose a PDF with content.'
  if (file.size > 5 * 1024 * 1024) return 'This file is too large. Choose a PDF no larger than 5 MiB.'
  if (file.type && !['application/pdf', 'application/octet-stream'].includes(file.type)) {
    return 'Choose a PDF document rather than another file type.'
  }
  try {
    if (await file.slice(0, 5).text() !== '%PDF-') {
      return 'This file does not have a PDF header. Choose the original PDF.'
    }
  } catch {
    return 'This file could not be read. Please choose it again.'
  }
  return ''
}
