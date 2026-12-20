import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { once } from 'node:events'
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto'
import { IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'

// Test-only Clerk instance and ephemeral signing key. Exercise the real SDK
// offline; never read a developer's Clerk credentials or contact Clerk.
const issuer = 'https://synthetic.clerk.accounts.dev'
const party = 'http://localhost:5173'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_' + Buffer.from(new URL(issuer).host + '$').toString('base64')
process.env.CLERK_SECRET_KEY = 'sk_test_' + randomUUID()
process.env.CLERK_JWT_KEY = publicKey.export({ type: 'spki', format: 'pem' })
process.env.FRONTEND_ORIGIN = party
process.env.CLERK_TELEMETRY_DISABLED = 'true'
Object.assign(process.env, {
  PGHOST: '127.0.0.1', PGPORT: '1', PGDATABASE: 'unused', PGUSER: 'unused', PGPASSWORD: 'unused',
})
const { default: app } = await import('../src/app.js')
const { getPool } = await import('../src/config/db.js')
const pool = getPool()
const localUser = { id: randomUUID(), account_status: 'active' }
beforeEach(t => {
  t.mock.method(pool, 'query', async (sql, params) => {
    assert.match(sql, /^SELECT id, account_status FROM public\.users/)
    assert.deepEqual(params, ['user_synthetic'])
    return { rows: [localUser] }
  })
})

function sessionToken({ expired = false, azp = party, userId = 'user_synthetic' } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const payload = encode({ sub: userId, sid: `sess_${userId}`, iss: issuer, azp,
    iat: now - 600, nbf: now - 600, exp: expired ? now - 300 : now + 300 })
  // Clerk distinguishes session JWTs from template and machine JWTs by category.
  const header = { alg: 'RS256', typ: 'JWT', kid: 'synthetic', cat: 'cl_B7d4PD111AAA' }
  const input = `${encode(header)}.${payload}`
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`
}
const validAuthorization = `Bearer ${sessionToken()}`

// A tiny synthetic PDF with a single page and a real cross-reference table.
function syntheticPdf() {
  const lines = ['CrediGuide synthetic fixture v1 - NOT A BUREAU REPORT', 'Bureau: TransUnion CIBIL', 'Report date: 2026-06-30']
  const content = `BT /F1 12 Tf 14 TL 40 740 Td ${lines.map(line => `(${line}) Tj T*`).join(' ')} ET`
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let text = '%PDF-1.4\n'
  const offsets = []
  for (const [index, object] of objects.entries()) {
    offsets.push(text.length)
    text += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = text.length
  text += `xref\n0 6\n0000000000 65535 f \n${offsets.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(`${text}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
}

const send = globalThis.fetch
const pdf = syntheticPdf()
const limit = 5 * 1024 * 1024
const analysis = { ruleset_version: '1.0.0', findings: [] }
const saved = { ...analysis, source: 'synthetic_fixture', report_date: '2026-06-30' }
let server, base
before(async () => {
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => new Promise(resolve => server.close(resolve)))

function form(bytes = pdf, type = 'application/pdf') {
  const data = new FormData()
  data.append('file', new Blob([bytes], { type }), 'private-name.pdf')
  return data
}
function post(body, query = '', options = {}) {
  return send(`${base}/api/reports/analyze-pdf${query}`, { method: 'POST', body, ...options,
    headers: { Authorization: validAuthorization, ...options.headers } })
}
async function checkError(response, status, code) {
  assert.equal(response.status, status)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { error: { code } })
}

for (const flag of ['', '?explain_findings=true', '?explain_findings=false']) {
  test(`synthetic PDF forwarding: ${flag || 'default'}`, async t => {
    const explained = flag.endsWith('true')
    const expected = explained ? { ...analysis, explanation_status: 'available', explanations: [] } : analysis
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url.pathname, '/api/v1/analyze-pdf')
      assert.equal(url.search, explained ? flag : '')
      assert.deepEqual([...options.body.keys()], ['file'])
      assert.equal(new Headers(options.headers).has('authorization'), false)
      const file = options.body.get('file')
      assert.equal(file.name, 'report.pdf')
      assert.equal(file.type, 'application/pdf')
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), pdf)
      return Response.json(expected)
    })
    const response = await post(form(pdf, 'application/octet-stream'), flag)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), expected)
    assert.equal(mock.mock.callCount(), 1)
  })
}

test('missing file', async () => checkError(await post(new FormData()), 422, 'expected_file'))

function reportsRequest(path = '', body, authorization = validAuthorization) {
  return send(`${base}/api/reports${path}`, { method: body ? 'POST' : 'GET', body,
    headers: authorization ? { Authorization: authorization } : {} })
}

const finding = { finding_code: 'INCOMPLETE_OR_INVALID_DATA', category: 'data_quality', severity: 'low',
  title: 'Missing data', description: 'A field is missing.', recommendation: 'Check the report.',
  evidence: { path: 'credit_accounts' } }

for (const scenario of ['zero findings', 'repeated codes', 'failed finding insert']) {
  test(`saved report transaction: ${scenario}`, async t => {
    const findings = scenario === 'zero findings' ? [] : [finding, { ...finding, evidence: { path: 'report_date' } }]
    const projection = { ...saved, findings }
    const reportId = randomUUID(), runId = randomUUID()
    const statements = []
    const inserts = []
    const client = {
      async query(sql, params) {
        const statement = sql.trim().split(/\s+/)[0]
        statements.push(statement)
        if (statement === 'SELECT') {
          assert.deepEqual(params, [localUser.id])
          return { rowCount: 1 }
        }
        if (sql.includes('INSERT INTO public.credit_reports')) {
          assert.deepEqual(params, [localUser.id, saved.source, saved.report_date, pdf.length])
          return { rows: [{ id: reportId }] }
        }
        if (sql.includes('INSERT INTO public.analysis_runs')) {
          assert.deepEqual(params.slice(0, 2), [reportId, saved.ruleset_version])
          return { rows: [{ id: runId }] }
        }
        if (sql.includes('INSERT INTO public.credit_findings')) {
          inserts.push(params)
          if (scenario === 'failed finding insert') throw new Error('private constraint details')
        }
      },
      release: t.mock.fn(),
    }
    const upstream = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url.pathname, '/api/v1/analyze-pdf/for-save')
      assert.equal(url.search, '')
      assert.equal(new Headers(options.headers).has('authorization'), false)
      return Response.json({ ...projection, explanations: ['must not be saved'] })
    })
    t.mock.method(pool, 'connect', async () => {
      assert.equal(upstream.mock.callCount(), 1)
      return client
    })
    const response = await reportsRequest('', form())
    if (scenario === 'failed finding insert') {
      await checkError(response, 503, 'report_service_unavailable')
      assert.deepEqual(statements, ['BEGIN', 'SELECT', 'INSERT', 'INSERT', 'INSERT', 'ROLLBACK'])
    } else {
      assert.equal(response.status, 201)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { report_id: reportId, ...projection })
      assert.deepEqual(statements, ['BEGIN', 'SELECT', 'INSERT', 'INSERT', ...findings.map(() => 'INSERT'), 'COMMIT'])
      assert.deepEqual(inserts, findings.map((f, i) => [runId, i, f.finding_code, f.category, f.severity,
        f.title, f.description, f.recommendation, f.evidence]))
    }
    assert.equal(client.release.mock.callCount(), 1)
  })
}

test('external synthetic v2 through Express and local FastAPI', {
  skip: !process.env.CREDIGUIDE_SYNTHETIC_V2_PDF || !process.env.AI_SERVICE_BASE_URL,
}, async t => {
  const bytes = await readFile(process.env.CREDIGUIDE_SYNTHETIC_V2_PDF)
  const temporary = await post(form(bytes))
  assert.equal(temporary.status, 200)
  const result = await temporary.json()
  const findings = result.findings.map(f => ({ ...f, evidence: { path: f.evidence.path } }))
  assert.equal(findings.filter(f => f.finding_code === 'HISTORICAL_DELAY').length, 9)
  const reportId = randomUUID(), runId = randomUUID(), inserts = []
  t.mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      if (sql.trim().startsWith('SELECT')) {
        assert.deepEqual(params, [localUser.id])
        return { rowCount: 1 }
      }
      if (sql.includes('INSERT INTO public.credit_reports')) {
        assert.deepEqual(params, [localUser.id, 'synthetic_fixture', '2026-12-20', bytes.length])
        return { rows: [{ id: reportId }] }
      }
      if (sql.includes('INSERT INTO public.analysis_runs')) return { rows: [{ id: runId }] }
      if (sql.includes('INSERT INTO public.credit_findings')) inserts.push(params)
    },
    release() {},
  }))
  const saved = await reportsRequest('', form(bytes))
  assert.equal(saved.status, 201)
  assert.deepEqual(await saved.json(), { report_id: reportId, source: 'synthetic_fixture',
    report_date: '2026-12-20', ruleset_version: result.ruleset_version, findings })
  assert.deepEqual(inserts, findings.map((f, i) => [runId, i, f.finding_code, f.category,
    f.severity, f.title, f.description, f.recommendation, f.evidence]))
})

test('unsupported persistence source never opens a transaction', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...saved, source: 'CIBIL' }))
  const connect = t.mock.method(pool, 'connect', () => { throw new Error('Unexpected transaction') })
  await checkError(await reportsRequest('', form()), 502, 'analysis_unavailable')
  assert.equal(connect.mock.callCount(), 0)
})

test('two active identities get separate summaries and cannot read each other’s saved report', async () => {
  const owners = ['user_a', 'user_b'].map(clerkId => ({
    clerkId, localId: randomUUID(), authorization: `Bearer ${sessionToken({ userId: clerkId })}`,
    summary: { report_id: randomUUID(), source: saved.source, report_date: saved.report_date, uploaded_at: '2026-07-01' },
  }))
  pool.query.mock.mockImplementation(async (sql, params) => {
    if (sql.startsWith('SELECT id, account_status')) {
      const owner = owners.find(item => item.clerkId === params[0])
      return { rows: [{ id: owner.localId, account_status: 'active' }] }
    }
    const { summary } = owners.find(item => item.localId === params[0])
    assert.match(sql, /WHERE r\.user_id = \$1/)
    if (params.length === 1) {
      assert.match(sql, /SELECT r\.id AS report_id, r\.bureau_name AS source, r\.report_date::text AS report_date, r\.uploaded_at FROM public\.credit_reports/)
      assert.match(sql, /ORDER BY r\.uploaded_at DESC, r\.id DESC LIMIT 50/)
      return { rows: [summary] }
    }
    assert.match(sql, /r\.user_id = \$1 AND r\.id = \$2/)
    assert.match(sql, /f\.analysis_run_id = run\.id/)
    assert.match(sql, /a\.credit_report_id = r\.id/)
    assert.match(sql, /ORDER BY f\.position NULLS LAST, f\.id/)
    return { rows: params[1] === summary.report_id ? [{ ...summary, ...saved, findings: [finding] }] : [] }
  })
  for (const owner of owners) {
    const other = owners.find(item => item !== owner)
    const get = path => reportsRequest(path, undefined, owner.authorization)
    const list = await get(`?user_id=${other.localId}`)
    assert.equal(list.status, 200)
    assert.equal(list.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await list.json(), { reports: [owner.summary] })
    const detail = await get(`/${owner.summary.report_id}`)
    assert.equal(detail.status, 200)
    assert.equal(detail.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await detail.json(), { ...owner.summary, ...saved, findings: [finding] })
    for (const id of [other.summary.report_id, randomUUID()]) {
      await checkError(await get(`/${id}?user_id=${other.localId}`), 404, 'report_not_found')
    }
  }
})

for (const status of ['suspended', 'deactivated']) {
  test(`${status} user cannot save, list or read reports`, async () => {
    pool.query.mock.mockImplementation(async sql => {
      assert.match(sql, /^SELECT id, account_status FROM public\.users/)
      return { rows: [{ ...localUser, account_status: status }] }
    })
    await checkError(await reportsRequest('', form()), 403, 'account_inactive')
    await checkError(await reportsRequest(), 403, 'account_inactive')
    await checkError(await reportsRequest(`/${randomUUID()}`), 403, 'account_inactive')
    assert.equal(pool.query.mock.callCount(), 3)
  })
}

test('all saved-report endpoints reject missing authentication before database access', async () => {
  await checkError(await reportsRequest('', form(), null), 401, 'unauthorized')
  await checkError(await reportsRequest('', undefined, null), 401, 'unauthorized')
  await checkError(await reportsRequest(`/${randomUUID()}`, undefined, null), 401, 'unauthorized')
  assert.equal(pool.query.mock.callCount(), 0)
})
test('unexpected form entries', async () => {
  for (const extra of [new Blob([pdf]), 'unexpected text']) {
    const body = form()
    body.append('other', extra)
    await checkError(await post(body), 422, 'invalid_multipart')
  }
})
test('empty PDF', async () => checkError(await post(form('')), 422, 'empty_pdf'))
test('invalid signature', async () => checkError(await post(form('private')), 422, 'unreadable_pdf'))
test('wrong media type', async () => checkError(await post(form(pdf, 'text/plain')), 415, 'expected_pdf'))
test('wrong request type', async () => checkError(await post('not multipart'), 415, 'expected_multipart'))
test('absent part media type accepted after signature check', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(analysis))
  const data = Buffer.concat([Buffer.from('--test\r\nContent-Disposition: form-data; name="file"; filename="test.pdf"\r\n\r\n'),
    pdf, Buffer.from('\r\n--test--\r\n')])
  assert.equal((await post(data, '', { headers: { 'Content-Type': 'multipart/form-data; boundary=test' } })).status, 200)
})
test('exactly 5 MiB', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(analysis))
  assert.equal((await post(form(Buffer.concat([pdf, Buffer.alloc(limit - pdf.length)])))).status, 200)
})
test('5 MiB plus one byte', async () => checkError(await post(form(Buffer.alloc(limit + 1))), 413, 'pdf_too_large'))
test('chunked envelope limit', async () => {
  async function* chunks() { for (let i = 0; i < 82; i++) yield Buffer.alloc(65536) }
  const response = await post(chunks(), '', { duplex: 'half', headers: { 'Content-Type': 'multipart/form-data; boundary=test' } })
  await checkError(response, 413, 'pdf_too_large')
})
test('invalid or repeated explanation flag', async () => {
  for (const query of ['?explain_findings=yes', '?explain_findings=true&explain_findings=false']) {
    await checkError(await post(form(), query), 422, 'invalid_query')
  }
})
test('unsupported format is forwarded by code only', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail: { code: 'unsupported_format', private: 'secret' } }, { status: 422 }))
  await checkError(await post(form()), 422, 'unsupported_format')
})
test('unrecognised provider response stays private', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('private upstream diagnostics', { status: 500 }))
  await checkError(await post(form()), 502, 'analysis_unavailable')
})
test('upstream unavailable', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('private connection details') })
  await checkError(await post(form()), 502, 'analysis_unavailable')
})
test('upstream timeout', async t => {
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', () => timeout(10))
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    await once(signal, 'abort')
    throw signal.reason
  })
  await checkError(await post(form()), 504, 'analysis_timeout')
})
test('cross-origin upload denied', async () => {
  await checkError(await post(form(), '', { headers: { Origin: 'https://unrelated.example' } }), 403, 'upload_not_allowed')
})
test('browser disconnection cancels the upstream request', { timeout: 3000 }, async t => {
  const started = Promise.withResolvers()
  const cancelled = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    started.resolve()
    await once(signal, 'abort')
    cancelled.resolve()
    throw signal.reason
  })
  const controller = new AbortController()
  const request = post(form(), '', { signal: controller.signal })
  await started.promise
  controller.abort()
  await assert.rejects(request, { name: 'AbortError' })
  await cancelled.promise
})
test('existing health route', async () => {
  const response = await send(`${base}/api/health`)
  assert.equal((await response.json()).status, 'ok')
  assert.equal(pool.query.mock.callCount(), 0)
})

test('database health only executes its diagnostic query', async () => {
  pool.query.mock.mockImplementation(async sql => {
    assert.match(sql, /^SELECT current_database\(\)/)
    return { rows: [{}] }
  })
  assert.equal((await send(`${base}/api/health/db`)).status, 200)
  assert.equal(pool.query.mock.callCount(), 1)
})

async function checkDeniedBeforeBody(t, headers, status, code) {
  const upstream = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected forwarding') })
  const on = IncomingMessage.prototype.on
  let bodyListeners = 0
  t.mock.method(IncomingMessage.prototype, 'on', function (event, listener) {
    if (this.method === 'POST' && event === 'data') bodyListeners++
    return on.call(this, event, listener)
  })
  await checkError(await send(`${base}/api/reports/analyze-pdf`, { method: 'POST', body: form(), headers }), status, code)
  assert.equal(bodyListeners, 0)
  assert.equal(upstream.mock.callCount(), 0)
}

for (const status of ['suspended', 'deactivated']) {
  test(`${status} account stops before upload processing`, async t => {
    pool.query.mock.mockImplementation(async () => ({ rows: [{ ...localUser, account_status: status }] }))
    await checkDeniedBeforeBody(t, { Authorization: validAuthorization }, 403, 'account_inactive')
    assert.equal(pool.query.mock.callCount(), 1)
  })
}

test('database failure stops before upload processing', async t => {
  pool.query.mock.mockImplementation(async () => { throw new Error('Private database diagnostics') })
  await checkDeniedBeforeBody(t, { Authorization: validAuthorization }, 503, 'user_service_unavailable')
})

for (const [name, authorization] of [
  ['missing', null], ['invalid', 'Bearer invalid'], ['expired', `Bearer ${sessionToken({ expired: true })}`],
  ['wrong authorized party', `Bearer ${sessionToken({ azp: 'https://unrelated.example' })}`],
]) {
  test(`${name} session stops before upload body processing`, async t => {
    const headers = authorization ? { Authorization: authorization } : {}
    await checkDeniedBeforeBody(t, headers, 401, 'unauthorized')
    assert.equal(pool.query.mock.callCount(), 0)
  })
}
