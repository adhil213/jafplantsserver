import { timingSafeEqual } from 'node:crypto'
import {
  clearSessionCookie,
  getAdminCookieSameSite,
  isMutationMethod,
  readSessionToken,
  resolveAdminSession,
  shouldUseSecureCookies,
} from '../services/adminAuth.js'

function tokensMatch(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') return false
  const expectedBuffer = Buffer.from(expected)
  const providedBuffer = Buffer.from(provided)
  return (
    expectedBuffer.length === providedBuffer.length &&
    timingSafeEqual(expectedBuffer, providedBuffer)
  )
}

export async function requireAdmin(req, res, next) {
  res.setHeader('Cache-Control', 'no-store')

  const token = readSessionToken(req)
  if (!token) {
    return res.status(401).json({ error: 'Sign in is required' })
  }

  try {
    const session = await resolveAdminSession(token)
    if (!session) {
      res.setHeader(
        'Set-Cookie',
        clearSessionCookie({
          secure: shouldUseSecureCookies(req),
          sameSite: getAdminCookieSameSite(),
        })
      )
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' })
    }

    req.adminUser = session.user
    req.adminSession = session
    req.adminSessionToken = token
    return next()
  } catch {
    return res.status(500).json({ error: 'Could not verify your session' })
  }
}

export function requireSuperAdmin(req, res, next) {
  if (req.adminUser?.role !== 'super_admin') {
    return res.status(403).json({ error: 'Super Admin access is required' })
  }
  return next()
}

export function requireCsrf(req, res, next) {
  if (!isMutationMethod(req.method)) return next()

  const provided = req.get?.('X-CSRF-Token') || req.headers?.['x-csrf-token']
  if (!tokensMatch(req.adminSession?.csrfToken, provided)) {
    return res.status(403).json({ error: 'Invalid or missing security token' })
  }

  return next()
}
