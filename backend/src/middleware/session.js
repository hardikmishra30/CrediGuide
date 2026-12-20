import { clerkMiddleware, getAuth } from '@clerk/express'
import { clerkPublishableKey, clerkSecretKey, frontendOrigin } from '../config/env.js'

const verify = clerkMiddleware({
  publishableKey: clerkPublishableKey,
  secretKey: clerkSecretKey,
  authorizedParties: [frontendOrigin],
})

// Cross-origin API callers supply a Clerk session bearer token. A missing
// session is a JSON 401, not a browser redirect to Clerk's sign-in page.
export function requireSession(req, res, next) {
  const unauthorized = () => res.status(401).json({ error: { code: 'unauthorized' } })
  if (!/^Bearer [^\s]+$/i.test(req.get('authorization') ?? '')) return unauthorized()
  if (!clerkSecretKey || !clerkPublishableKey) {
    return res.status(503).json({ error: { code: 'authentication_unavailable' } })
  }
  return verify(req, res, error => {
    if (error) return unauthorized()
    const session = getAuth(req, { acceptsToken: 'session_token' })
    if (!session.isAuthenticated || !session.sessionId || !session.userId) return unauthorized()
    next()
  })
}
