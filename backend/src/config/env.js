import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'

dotenv.config({
  path: fileURLToPath(new URL('../../.env', import.meta.url)),
  quiet: true,
})

export const port = Number(process.env.PORT ?? 3000)
export const clerkPublishableKey = process.env.CLERK_PUBLISHABLE_KEY
export const clerkSecretKey = process.env.CLERK_SECRET_KEY
export const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://127.0.0.1:5173'

function localAiOrigin(value) {
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
        !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) {
      return url.origin
    }
  } catch { /* Report a configuration error without echoing the value. */ }
  throw new Error('AI_SERVICE_BASE_URL must be a local HTTP(S) origin')
}

export const aiServiceBaseUrl = localAiOrigin(process.env.AI_SERVICE_BASE_URL ?? 'http://127.0.0.1:8000')
