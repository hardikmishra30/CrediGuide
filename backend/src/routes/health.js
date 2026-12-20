import { Router } from 'express'
import { getPool } from '../config/db.js'

const router = Router()

router.get('/health', (_request, response) => {
  response.json({ status: 'ok', message: 'CrediGuide backend is running.' })
})

router.get('/health/db', async (_request, response) => {
  try {
    const result = await getPool().query(
      'SELECT current_database() AS database, current_user AS username, version() AS version',
    )
    response.json({ status: 'ok', ...result.rows[0] })
  } catch {
    response.status(503).json({ status: 'error', message: 'Database unavailable.' })
  }
})

export default router
