import { Pool } from 'pg'
import './env.js'

let pool

export function getPool() {
  if (pool) return pool

  const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD } = process.env
  const port = Number(PGPORT)
  if (!PGHOST || !PGDATABASE || !PGUSER || !PGPASSWORD ||
      !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Database configuration is incomplete or invalid')
  }

  pool = new Pool({
    host: PGHOST,
    port,
    database: PGDATABASE,
    user: PGUSER,
    password: PGPASSWORD,
    connectionTimeoutMillis: 5000,
  })
  pool.on('error', () => console.error('Idle database connection lost'))
  return pool
}

export async function closePool() {
  if (pool) await pool.end()
}
