import 'dotenv/config'
import express from 'express'
import { connectDB, disconnectDB } from './db.js'
import { adminRouter } from './routes/admin.js'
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

const allowedOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use((req, res, next) => {
  const origin = req.headers.origin
  if (allowedOrigins.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', '*')
  } else if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204)
  }
  next()
})

app.use(express.json())
app.use(catalogueRouter)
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
