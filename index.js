import 'dotenv/config'
import express from 'express'
import mongoose from 'mongoose'
import { parseAllowedOrigins, resolveCorsOrigin } from './lib/cors.js'
import { createRateLimiterFromEnv } from './lib/rateLimit.js'
import { connectDB, disconnectDB, isDbReady } from './db.js'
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
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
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
  skip: (req) => {
    const path = req.path.replace(/\/+$/, '')
    return path === '/health' || path === '/ready'
  },
})

app.use(publicRateLimiter)
app.use(express.json({ limit: '200kb' }))
app.use((error, req, res, next) => {
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' })
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' })
  }
  return next(error)
})

app.use(catalogueRouter)
app.use('/admin', adminAuthRouter)
app.use('/admin', adminRouter)

app.get('/health', (req, res) => {
  res.json({ ok: true })
})

app.get('/ready', (req, res) => {
  if (!isDbReady()) {
    return res.status(503).json({ ok: false, error: 'Database is not ready' })
  }
  return res.json({ ok: true })
})

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' })
})

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body' })
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' })
  }
  if (error?.name === 'MulterError') {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Each image must be 5 MB or smaller' })
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: 'Too many images uploaded at once' })
    }
    return res.status(400).json({ error: 'Invalid image upload' })
  }
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ error: error.message || 'Request failed' })
  }

  console.error('Unhandled API error:', {
    method: req.method,
    path: req.originalUrl,
    message: error?.message || String(error),
  })
  return res.status(500).json({ error: 'Something went wrong. Please try again.' })
})

let server
let shuttingDown = false

async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Shutting down (${signal})...`)
  const forceTimer = setTimeout(() => process.exit(exitCode || 1), 10000)
  forceTimer.unref?.()

  const closeDbAndExit = async (code) => {
    try {
      await disconnectDB()
    } catch (error) {
      console.error('Error during shutdown:', error?.message || error)
      process.exit(1)
    }
    process.exit(code)
  }

  if (!server) {
    await closeDbAndExit(exitCode)
    return
  }

  server.close(async () => {
    await closeDbAndExit(exitCode)
  })
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason)
})

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error)
  void shutdown('uncaughtException', 1)
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    void shutdown(signal, 0)
  })
}

server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`)
  void warmAdminCache().catch((error) => {
    console.error('Admin cache warm failed:', error?.message || error)
  })
})
