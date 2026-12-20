import express from 'express'
import multer from 'multer'
import { MIMEType } from 'node:util'
import { frontendOrigin } from '../config/env.js'
import { analyzePdf } from '../services/aiAnalysis.js'
import { requireSession } from '../middleware/session.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { listReports, readReport, saveReport } from '../services/reports.js'

const router = express.Router()
const fileLimit = 5 * 1024 * 1024
const readEnvelope = express.raw({ type: 'multipart/form-data', inflate: false, limit: fileLimit + 65536 })
const parseUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, parts: 1, fields: 0, fileSize: fileLimit },
  streamHandler(req, parser) { parser.end(req.envelope) },
}).single('file')

// Busboy reports text/plain for a file with no Content-Type. Distinguish that
// from an explicit text/plain part; never inspect or log the PDF as text.
function missingPartType(req) {
  const boundary = new MIMEType(req.headers['content-type']).params.get('boundary')
  const firstLine = Buffer.from(`--${boundary}\r\n`)
  const end = req.envelope.indexOf('\r\n\r\n')
  if (!req.envelope.subarray(0, firstLine.length).equals(firstLine) || end < 0 || end > 16384) return false
  const headers = req.envelope.toString('latin1', firstLine.length, end)
  const typeHeaders = headers.split('\r\n').filter(line => /^content-type:/i.test(line))
  return !/\r\n[ \t]/.test(headers) && typeHeaders.every(line => line.slice('content-type:'.length).trim() === '')
}

function reject(res, status, code) {
  return res.status(status).json({ error: { code } })
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const upload = [(req, res, next) => {
  if (process.env.NODE_ENV === 'production' || (req.headers.origin && req.headers.origin !== frontendOrigin)) {
    return reject(res, 403, 'upload_not_allowed')
  }
  next()
}, requireSession, (req, res, next) => {
  const parameter = req.query.explain_findings
  if (Object.keys(req.query).some(key => key !== 'explain_findings' || req.route.path === '/') ||
      (parameter !== undefined && parameter !== 'true' && parameter !== 'false')) {
    return reject(res, 422, 'invalid_query')
  }
  if (!req.is('multipart/form-data')) return reject(res, 415, 'expected_multipart')
  next()
}, requireActiveUser, readEnvelope, (req, res, next) => {
  req.envelope = req.body
  parseUpload(req, res, error => {
    if (error) return next(error)
    if (!req.file) return reject(res, 422, 'expected_file')
    const { mimetype, buffer } = req.file
    if (!['application/pdf', 'application/octet-stream', ''].includes(mimetype) &&
        !(mimetype === 'text/plain' && missingPartType(req))) return reject(res, 415, 'expected_pdf')
    delete req.envelope
    if (!buffer.length) return reject(res, 422, 'empty_pdf')
    if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) return reject(res, 422, 'unreadable_pdf')
    next()
  })
}]

function handleAnalysis(forSave) {
  return async (req, res) => {
    if (res.destroyed) return
    const startedAt = new Date()
    const controller = new AbortController()
    const cancel = () => controller.abort()
    res.once('close', cancel)
    try {
      const result = await analyzePdf(req.file.buffer, req.query.explain_findings === 'true', controller.signal, forSave)
      if (res.destroyed) return
      if (!forSave || result.status !== 200) return res.status(result.status).json(result.body)
      const reportId = await saveReport(req.localUserId, result.body, req.file.size, startedAt)
      if (res.destroyed) return
      if (!reportId) return reject(res, 403, 'account_inactive')
      res.status(201).json({ report_id: reportId, ...result.body })
    } catch {
      if (!res.destroyed) reject(res, 503, 'report_service_unavailable')
    } finally {
      res.off('close', cancel)
    }
  }
}

function uploadError(error, req, res, next) {
  if (res.destroyed || res.headersSent) return
  if (error.code === 'LIMIT_FILE_SIZE' || error.type === 'entity.too.large') return reject(res, 413, 'pdf_too_large')
  return reject(res, 422, 'invalid_multipart')
}

router.post('/analyze-pdf', upload, handleAnalysis(false), uploadError)
router.post('/', upload, handleAnalysis(true), uploadError)

router.get('/', requireSession, requireActiveUser, async (req, res) => {
  try {
    res.json({ reports: await listReports(req.localUserId) })
  } catch {
    reject(res, 503, 'report_service_unavailable')
  }
})

router.get('/:reportId', requireSession, requireActiveUser, async (req, res) => {
  const { reportId } = req.params
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(reportId)) return reject(res, 404, 'report_not_found')
  try {
    const report = await readReport(req.localUserId, reportId)
    if (!report) return reject(res, 404, 'report_not_found')
    res.json(report)
  } catch {
    reject(res, 503, 'report_service_unavailable')
  }
})

export default router
