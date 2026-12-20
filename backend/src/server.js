import app from './app.js'
import { port } from './config/env.js'
import { closePool } from './config/db.js'

const server = app.listen(port, '127.0.0.1', (error) => {
  if (error) throw error
  console.log(`CrediGuide backend listening on port ${port}`)
})

function shutdown() {
  server.close(async () => {
    try {
      await closePool()
    } catch {
      console.error('Database pool shutdown failed')
      process.exitCode = 1
    }
  })
  process.removeListener('SIGINT', shutdown)
  process.removeListener('SIGTERM', shutdown)
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
