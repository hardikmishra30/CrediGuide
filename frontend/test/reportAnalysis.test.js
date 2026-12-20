import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeReport, loadSavedReports, signInRequired } from '../src/services/reportAnalysis.js'

const file = new Blob(['%PDF-1.4\nCrediGuide synthetic fixture v1 - NOT A BUREAU REPORT'], { type: 'application/pdf' })
const report = { report_id: 'a0000000-0000-4000-8000-000000000001', source: 'synthetic_fixture', findings: [] }

test('save, list, reopen and temporary analysis each request a fresh session', async t => {
  const controller = new AbortController()
  let count = 0
  const token = async options => {
    assert.deepEqual(options, { skipCache: true })
    return `fixture-${++count}`
  }
  const paths = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    paths.push(url.pathname + url.search)
    assert.equal(options.headers.Authorization, `Bearer fixture-${count}`)
    assert.equal(options.signal, controller.signal)
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'error')
    if (options.method === 'POST') {
      assert.deepEqual([...options.body.keys()], ['file'])
      assert.equal(options.body.get('file').name, 'report.pdf')
    } else {
      assert.equal(options.method, 'GET')
      assert.equal(options.body, undefined)
    }
    return Response.json(options.method === 'GET' && url.pathname === '/api/reports' ? { reports: [] } : report)
  })
  assert.deepEqual(await analyzeReport(file, { save: true, explain: true }, controller.signal, token), report)
  assert.deepEqual(await loadSavedReports(undefined, token, controller.signal), { reports: [] })
  assert.deepEqual(await loadSavedReports(report.report_id, token, controller.signal), report)
  await analyzeReport(file, { save: false, explain: true }, controller.signal, token)
  assert.deepEqual(paths, ['/api/reports', '/api/reports', `/api/reports/${report.report_id}`, '/api/reports/analyze-pdf?explain_findings=true'])
  assert.equal(count, 4)
})

test('late token after cancellation cannot send a PDF', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request') })
  const controller = new AbortController()
  const token = Promise.withResolvers()
  const pending = analyzeReport(file, { save: true }, controller.signal, () => token.promise)
  controller.abort()
  token.resolve('synthetic')
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
})

test('missing or foreign detail and expired-session upload show safe errors without retry', async t => {
  const signal = new AbortController().signal
  const token = async () => 'synthetic'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 'report_not_found' } }, { status: 404 }))
  await assert.rejects(loadSavedReports(report.report_id, token, signal), { message: 'Saved report not found.' })
  fetch.mock.mockImplementation(async () => new Response(null, { status: 401 }))
  await assert.rejects(analyzeReport(file, { save: true }, signal, token), { message: signInRequired })
  assert.equal(fetch.mock.callCount(), 2)
})
