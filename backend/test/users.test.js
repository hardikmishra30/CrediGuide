import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'

// Capture explicit opt-in BEFORE the application imports dotenv. No PG* fallback.
const disposableUrl = process.env.CREDIGUIDE_TEST_DATABASE_URL
const { resolveUser } = await import('../src/services/users.js')

const profile = {
  firstName: ' Test ', lastName: ' Person ', primaryEmailAddressId: 'primary',
  emailAddresses: [
    { id: 'other', emailAddress: 'secondary@example.invalid', verification: { status: 'verified' } },
    { id: 'primary', emailAddress: 'primary@example.invalid', verification: { status: 'verified' } },
  ],
}

function memoryDb() {
  const users = new Map()
  const inserts = []
  return {
    users, inserts,
    async query(sql, params) {
      const [id] = params
      if (sql.startsWith('SELECT')) {
        assert.match(sql, /WHERE clerk_user_id = \$1$/)
        return { rows: users.has(id) ? [users.get(id)] : [] }
      }
      assert.match(sql, /INSERT INTO public\.users \(clerk_user_id, full_name, email\)/)
      assert.match(sql, /ON CONFLICT \(clerk_user_id\) DO NOTHING\s+RETURNING id, account_status/)
      inserts.push(params)
      if (users.has(id)) return { rows: [] }
      const user = { id: randomUUID(), account_status: 'active' }
      users.set(id, user)
      return { rows: [user] }
    },
  }
}

test('first use provisions by Clerk ID; repeated access only reads current status', async t => {
  const db = memoryDb()
  const fetchProfile = t.mock.fn(async () => profile)
  const first = await resolveUser('user_a', db, fetchProfile)
  assert.equal(first.account_status, 'active')
  db.users.set('user_a', { ...first, account_status: 'suspended' })
  assert.deepEqual(await resolveUser('user_a', db, fetchProfile), { id: first.id, account_status: 'suspended' })
  assert.equal(fetchProfile.mock.callCount(), 1)
  assert.deepEqual(fetchProfile.mock.calls[0].arguments, ['user_a'])
  assert.deepEqual(db.inserts, [['user_a', 'Test Person', 'primary@example.invalid']])
})

test('different Clerk IDs with the same email get separate UUIDs', async () => {
  const db = memoryDb()
  const a = await resolveUser('user_a', db, async () => profile)
  const b = await resolveUser('user_b', db, async () => profile)
  assert.notEqual(a.id, b.id)
  assert.equal(db.users.size, 2)
})

for (const [name, getProfile, expectedName] of [
  ['missing profile fields', async () => ({ firstName: '   ' }), null],
  ['unverified primary email', async () => ({
    lastName: ' Person ', primaryEmailAddressId: 'primary',
    emailAddresses: [profile.emailAddresses[0], { ...profile.emailAddresses[1], verification: { status: 'unverified' } }],
  }), 'Person'],
  ['Clerk profile outage', async () => { throw new Error('Unavailable') }, null],
]) {
  test(`${name} permits provisioning without an email`, async () => {
    const db = memoryDb()
    await resolveUser('user_a', db, getProfile)
    assert.deepEqual(db.inserts, [['user_a', expectedName, null]])
  })
}

test('concurrent misses converge on one row in the simulated store', async () => {
  const db = memoryDb()
  const results = await Promise.all([1, 2].map(() => resolveUser('user_a', db, async () => profile)))
  assert.equal(db.inserts.length, 2)
  assert.equal(db.users.size, 1)
  assert.deepEqual(results[0], results[1])
})

test('a losing insert reads the winning account status', async () => {
  const db = memoryDb()
  const winner = { id: randomUUID(), account_status: 'deactivated' }
  const result = await resolveUser('user_a', db, async () => {
    db.users.set('user_a', winner)
    return profile
  })
  assert.deepEqual(result, winner)
  assert.equal(db.inserts.length, 1)
})

test('PostgreSQL: concurrent first requests return the same stored UUID', {
  skip: !disposableUrl && 'No explicit disposable test database configured',
}, async () => {
  const url = URL.parse(disposableUrl)
  const database = 'crediguide_test'
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) || !url.port || !url.username || !url.password ||
      url.pathname !== `/${database}` || url.search || url.hash || process.env.PGDATABASE === database) {
    throw new Error('Requires a dedicated local crediguide_test database with explicit connection settings')
  }
  // Use the pre-migrated disposable DB only. No schema setup or shared-table truncation.
  const pool = new Pool({ host: url.hostname, port: Number(url.port), database,
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), connectionTimeoutMillis: 3000 })
  const clients = []
  const id = `stage16_test_${randomUUID()}`
  let verifiedTarget = false
  try {
    for (let i = 0; i < 2; i++) {
      const client = await pool.connect()
      clients.push(client)
      assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name, database)
    }
    verifiedTarget = true
    // Both connections must observe the miss before either is allowed to insert.
    const ready = Promise.withResolvers()
    let misses = 0
    const getProfile = async () => {
      if (++misses === 2) ready.resolve()
      await ready.promise
      return profile
    }
    const [a, b] = await Promise.all(clients.map(client => resolveUser(id, client, getProfile)))
    assert.deepEqual(a, b)
    const stored = await clients[0].query('SELECT id, account_status FROM public.users WHERE clerk_user_id = $1', [id])
    assert.deepEqual(stored.rows, [a])
  } finally {
    try {
      if (verifiedTarget) await clients[0].query('DELETE FROM public.users WHERE clerk_user_id = $1', [id])
    } finally {
      for (const client of clients) client.release()
      await pool.end()
    }
  }
})
