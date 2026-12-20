import { getAuth } from '@clerk/express'
import { resolveUser } from '../services/users.js'

export async function requireActiveUser(req, res, next) {
  try {
    const { userId } = getAuth(req, { acceptsToken: 'session_token' })
    const user = await resolveUser(userId)
    if (user.account_status !== 'active') {
      return res.status(403).json({ error: { code: 'account_inactive' } })
    }
    req.localUserId = user.id
  } catch {
    return res.status(503).json({ error: { code: 'user_service_unavailable' } })
  }
  next()
}
