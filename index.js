import 'dotenv/config'
import express from 'express'
import { parseAllowedOrigins, resolveCorsOrigin } from './lib/cors.js'
import { createRateLimiterFromEnv } from './lib/rateLimit.js'
import { connectDB, disconnectDB } from './db.js'
import { adminRouter } from './routes/admin.js'
import { adminAuthRouter } from './routes/adminAuth.js'
import { catalogueRouter } from './routes/catalogue.js'
import { warmAdminCache } from './services/adminProducts.js'

const port = Number(process.env.PORT) || 3001

try {
  const connection = await connectDB()
  console.log(`MongoDB connected: ${connection.name}`)
} catch {
  console.error('Failed to connect to MongoDB. Check MONGODB_URI and network access.')
  process.exit(1)
}

const app = express()
app.disable('x-powered-by')

const trustProxy = process.env.TRUST_PROXY?.trim()
if (trustProxy) {
  app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy)
} else {
  app.set('trust proxy', false)
}

const allowedOrigins = parseAllowedOrigins(process.env.CORS_ORIGIN)

if (process.env.NODE_ENV === 'production' && allowedOrigins.includes('*')) {
  console.error('CORS_ORIGIN must list explicit origins in production.')
  process.exit(1)
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
  next()
})

app.use((req, res, next) => {
  const origin = req.headers.origin
  const allowedOrigin = resolveCorsOrigin(origin, allowedOrigins)

  if (allowedOrigins.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  } else {
    res.setHeader('Vary', 'Origin')
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
    }
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token')
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204)
  }
  next()
})

const publicRateLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_GENERAL_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_GENERAL_MAX',
  windowMs: 60_000,
  max: 300,
  keyPrefix: 'public',
  skip: (req) => req.path.replace(/\/+$/, '') === '/health',
})

app.use(publicRateLimiter)
app.use(express.json())
app.use(catalogueRouter)
app.use('/admin', adminAuthRouter)
app.use('/admin', adminRouter)

app.get('/health', (req, res) => {
  res.json({ ok: true })
})

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' })
})

const server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`)
  void warmAdminCache()
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await disconnectDB()
      process.exit(0)
    })
  })
}
