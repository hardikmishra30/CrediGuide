import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { frontendOrigin } from './config/env.js'
import { handleError, notFound } from './middleware/errors.js'
import healthRoutes from './routes/health.js'
import reports from './routes/reports.js'

const app = express()

app.use(helmet())
app.use(cors({ origin: frontendOrigin }))
app.use('/api/reports', reports)
app.use(express.json())
app.use('/api', healthRoutes)
app.use(notFound)
app.use(handleError)

export default app
