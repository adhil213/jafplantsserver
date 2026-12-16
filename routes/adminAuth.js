import { Router } from 'express'
import { createRateLimiterFromEnv } from '../lib/rateLimit.js'
import { requireAdmin, requireCsrf, requireSuperAdmin } from '../middleware/adminAuth.js'
import { logAdminActivity } from '../services/adminActivity.js'
import {
  authenticateAdmin,
  changeOwnPassword,
  clearSessionCookie,
  createAdminSession,
  createStaffAccount,
  deleteAdminSession,
  deleteStaffAccount,
  getAdminCookieSameSite,
  getAdminSessionTtlMs,
  listStaffAccounts,
  normalizeUsername,
  resetStaffPassword,
  serializeSessionCookie,
  setStaffActive,
  shouldUseSecureCookies,
  toSafeAdminUser,
} from '../services/adminAuth.js'

export const adminAuthRouter = Router()

const loginRateLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_LOGIN_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_LOGIN_MAX',
  windowMs: 15 * 60_000,
  max: 10,
  keyPrefix: 'admin-login-ip',
  message: 'Too many sign-in attempts. Please wait and try again.',
})

const loginUserRateLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_LOGIN_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_LOGIN_MAX',
  windowMs: 15 * 60_000,
  max: 10,
  keyPrefix: 'admin-login-user',
  keyGenerator(req) {
    const username = normalizeUsername(req.body?.username)
    if (!username) return ''
    const ip = req.ip || req.socket?.remoteAddress || 'unknown'
    return `${ip}:${username}`
  },
  message: 'Too many sign-in attempts. Please wait and try again.',
})

function sendAuthError(res, error, fallback) {
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ error: error.message })
  }
  if (error?.code === 11000) {
    return res.status(409).json({ error: 'That username is already in use' })
  }
  if (error?.name === 'CastError') {
    return res.status(404).json({ error: 'Staff account not found' })
  }
  if (error?.name === 'ValidationError') {
    return res.status(400).json({ error: error.message })
  }
  return res.status(500).json({ error: fallback })
}

adminAuthRouter.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

adminAuthRouter.post('/auth/login', loginRateLimiter, loginUserRateLimiter, async (req, res) => {
  try {
    const user = await authenticateAdmin({
      username: req.body?.username,
      password: req.body?.password,
    })

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' })
    }

    const { token, csrfToken, expiresAt } = await createAdminSession(user._id)
    const maxAgeSeconds = Math.floor(getAdminSessionTtlMs() / 1000)

    res.setHeader(
      'Set-Cookie',
      serializeSessionCookie(token, {
        maxAgeSeconds,
        secure: shouldUseSecureCookies(req),
        sameSite: getAdminCookieSameSite(),
      })
    )

    void logAdminActivity(user, {
      action: 'login',
      entityType: 'auth',
      entityId: user._id,
      entityLabel: user.username,
    })

    return res.json({
      user: toSafeAdminUser(user),
      csrfToken,
      expiresAt,
    })
  } catch (error) {
    return sendAuthError(res, error, 'Could not sign in right now')
  }
})

adminAuthRouter.get('/auth/session', requireAdmin, (req, res) => {
  res.json({
    user: toSafeAdminUser(req.adminUser),
    csrfToken: req.adminSession.csrfToken,
    expiresAt: req.adminSession.expiresAt,
  })
})

adminAuthRouter.post(
  '/auth/change-password',
  requireAdmin,
  requireSuperAdmin,
  requireCsrf,
  async (req, res) => {
    try {
      const user = await changeOwnPassword(req.adminUser._id, {
        currentPassword: req.body?.currentPassword,
        newPassword: req.body?.newPassword,
        keepSessionId: req.adminSession._id,
      })

      if (!user) return res.status(404).json({ error: 'Admin account not found' })
      void logAdminActivity(req.adminUser, {
        action: 'change-password',
        entityType: 'auth',
        entityId: req.adminUser._id,
        entityLabel: req.adminUser.username,
      })
      return res.json({ ok: true, user })
    } catch (error) {
      return sendAuthError(res, error, 'Could not change the password')
    }
  }
)

adminAuthRouter.post('/auth/logout', requireAdmin, requireCsrf, async (req, res) => {
  try {
    await deleteAdminSession(req.adminSession._id)
    void logAdminActivity(req.adminUser, {
      action: 'logout',
      entityType: 'auth',
      entityId: req.adminUser._id,
      entityLabel: req.adminUser.username,
    })
    res.setHeader(
      'Set-Cookie',
      clearSessionCookie({
        secure: shouldUseSecureCookies(req),
        sameSite: getAdminCookieSameSite(),
      })
    )
    return res.json({ ok: true })
  } catch (error) {
    return sendAuthError(res, error, 'Could not sign out right now')
  }
})

adminAuthRouter.get('/staff', requireAdmin, requireSuperAdmin, async (req, res) => {
  try {
    const items = await listStaffAccounts()
    res.json({ items })
  } catch (error) {
    sendAuthError(res, error, 'Failed to load staff accounts')
  }
})

adminAuthRouter.post('/staff', requireAdmin, requireSuperAdmin, requireCsrf, async (req, res) => {
  try {
    const result = await createStaffAccount({
      username: req.body?.username,
      password: req.body?.password,
    })
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'staff',
      entityId: result?.staff?.id,
      entityLabel: result?.staff?.username || 'Staff',
    })
    res.status(201).json(result)
  } catch (error) {
    sendAuthError(res, error, 'Failed to create staff account')
  }
})

adminAuthRouter.patch(
  '/staff/:id',
  requireAdmin,
  requireSuperAdmin,
  requireCsrf,
  async (req, res) => {
    try {
      if (typeof req.body?.isActive !== 'boolean') {
        return res.status(400).json({ error: 'isActive must be true or false' })
      }

      const staff = await setStaffActive(req.params.id, req.body.isActive)
      if (!staff) return res.status(404).json({ error: 'Staff account not found' })
      void logAdminActivity(req.adminUser, {
        action: req.body.isActive ? 'activate' : 'deactivate',
        entityType: 'staff',
        entityId: staff.id,
        entityLabel: staff.username,
      })
      return res.json({ staff })
    } catch (error) {
      return sendAuthError(res, error, 'Failed to update staff account')
    }
  }
)

adminAuthRouter.post(
  '/staff/:id/reset-password',
  requireAdmin,
  requireSuperAdmin,
  requireCsrf,
  async (req, res) => {
    try {
      const result = await resetStaffPassword(req.params.id, req.body?.password)
      if (!result) return res.status(404).json({ error: 'Staff account not found' })
      void logAdminActivity(req.adminUser, {
        action: 'reset-password',
        entityType: 'staff',
        entityId: result?.staff?.id || req.params.id,
        entityLabel: result?.staff?.username || 'Staff',
      })
      return res.json(result)
    } catch (error) {
      return sendAuthError(res, error, 'Failed to reset staff password')
    }
  }
)

adminAuthRouter.delete(
  '/staff/:id',
  requireAdmin,
  requireSuperAdmin,
  requireCsrf,
  async (req, res) => {
    try {
      const staff = await deleteStaffAccount(req.params.id)
      if (!staff) return res.status(404).json({ error: 'Staff account not found' })
      void logAdminActivity(req.adminUser, {
        action: 'delete',
        entityType: 'staff',
        entityId: staff.id,
        entityLabel: staff.username,
      })
      return res.json({ ok: true })
    } catch (error) {
      return sendAuthError(res, error, 'Failed to delete staff account')
    }
  }
)
