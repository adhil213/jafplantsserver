import { createHash, randomBytes, randomInt } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { AdminSession } from '../models/AdminSession.js'
import { AdminUser } from '../models/AdminUser.js'

export const ADMIN_SESSION_COOKIE = 'jaf_admin_session'
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_BYTES = 72
export const BCRYPT_ROUNDS = 12
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,32}$/

const DUMMY_PASSWORD_HASH = '$2b$12$XOS8K1iKwd5CBuQ6yYUAj.QD3aKZ/jy1vnuuZCKl4pWQI2izcseAC'

const TEMP_PASSWORD_GROUPS = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnopqrstuvwxyz',
  '23456789',
  '!@#$%^&*',
]
const TEMP_PASSWORD_ALPHABET = TEMP_PASSWORD_GROUPS.join('')

export function authError(message, statusCode = 400) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

export function normalizeUsername(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
}

export function validateUsername(value) {
  const username = normalizeUsername(value)
  if (!USERNAME_PATTERN.test(username)) {
    throw authError('Username must be 3-32 characters using letters, numbers, dots, dashes, or underscores')
  }
  return username
}

export function validatePassword(password) {
  if (typeof password !== 'string') {
    throw authError('Password is required')
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw authError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    throw authError(`Password must be ${PASSWORD_MAX_BYTES} bytes or fewer`)
  }
  return password
}

export function generateTemporaryPassword(length = 18) {
  const size = Math.max(PASSWORD_MIN_LENGTH, Math.floor(length))
  const characters = TEMP_PASSWORD_GROUPS.map(
    (group) => group[randomInt(0, group.length)]
  )

  while (characters.length < size) {
    characters.push(TEMP_PASSWORD_ALPHABET[randomInt(0, TEMP_PASSWORD_ALPHABET.length)])
  }

  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(0, index + 1)
    ;[characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]]
  }

  return characters.join('')
}

export async function hashPassword(password) {
  return bcrypt.hash(validatePassword(password), BCRYPT_ROUNDS)
}

export async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string' || !passwordHash) {
    return false
  }
  return bcrypt.compare(password, passwordHash)
}

export function toSafeAdminUser(user) {
  if (!user) return null

  const id = user._id ?? user.id
  return {
    id: id ? String(id) : '',
    username: user.username,
    role: user.role,
    isActive: Boolean(user.isActive),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
  }
}

export function getAdminSessionTtlMs() {
  const configured = Number(process.env.ADMIN_SESSION_TTL_MS)
  if (Number.isFinite(configured) && configured > 0) {
    return Math.max(60_000, Math.floor(configured))
  }
  return ADMIN_SESSION_TTL_MS
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url')
}

export function createCsrfToken() {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export async function createAdminSession(userId) {
  const token = createSessionToken()
  const csrfToken = createCsrfToken()
  const expiresAt = new Date(Date.now() + getAdminSessionTtlMs())

  await AdminSession.create({
    user: userId,
    tokenHash: hashSessionToken(token),
    csrfToken,
    expiresAt,
  })

  return { token, csrfToken, expiresAt }
}

export async function resolveAdminSession(token) {
  if (typeof token !== 'string' || !token || token.length > 256) return null

  const session = await AdminSession.findOne({
    tokenHash: hashSessionToken(token),
    expiresAt: { $gt: new Date() },
  })
    .populate({
      path: 'user',
      select: 'username role isActive lastLoginAt createdAt updatedAt',
    })
    .lean()

  if (!session) return null

  if (!session.user || !session.user.isActive) {
    await AdminSession.deleteOne({ _id: session._id })
    return null
  }

  return session
}

export async function deleteAdminSession(sessionId) {
  if (!sessionId) return false
  const result = await AdminSession.deleteOne({ _id: sessionId })
  return result.deletedCount > 0
}

export async function revokeAdminUserSessions(userId) {
  if (!userId) return
  await AdminSession.deleteMany({ user: userId })
}

export async function authenticateAdmin({ username, password } = {}) {
  const normalizedUsername = normalizeUsername(username)
  if (!normalizedUsername || typeof password !== 'string' || !password) {
    return null
  }

  const user = await AdminUser.findOne({ username: normalizedUsername }).select('+passwordHash')
  if (!user) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH)
    return null
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash)
  if (!passwordMatches || !user.isActive) return null

  user.lastLoginAt = new Date()
  await AdminUser.updateOne({ _id: user._id }, { $set: { lastLoginAt: user.lastLoginAt } })
  return user
}

export async function listStaffAccounts() {
  const users = await AdminUser.find({ role: 'staff' })
    .select('username role isActive lastLoginAt createdAt updatedAt')
    .sort({ username: 1 })
    .lean()

  return users.map(toSafeAdminUser)
}

export async function createStaffAccount({ username, password } = {}) {
  const normalizedUsername = validateUsername(username)
  const generated = password == null || password === ''
  const rawPassword = generated ? generateTemporaryPassword() : password

  if (await AdminUser.exists({ username: normalizedUsername })) {
    throw authError('That username is already in use', 409)
  }

  const user = await AdminUser.create({
    username: normalizedUsername,
    passwordHash: await hashPassword(rawPassword),
    role: 'staff',
    isActive: true,
  })

  return {
    staff: toSafeAdminUser(user),
    temporaryPassword: generated ? rawPassword : null,
  }
}

export async function createSuperAdminAccount({ username, password } = {}) {
  const normalizedUsername = validateUsername(username)
  const generated = password == null || password === ''
  const rawPassword = generated ? generateTemporaryPassword() : password

  if (await AdminUser.exists({ username: normalizedUsername })) {
    throw authError('That username is already in use', 409)
  }

  const user = await AdminUser.create({
    username: normalizedUsername,
    passwordHash: await hashPassword(rawPassword),
    role: 'super_admin',
    isActive: true,
  })

  return {
    staff: toSafeAdminUser(user),
    temporaryPassword: generated ? rawPassword : null,
  }
}

export async function changeOwnPassword(userId, { currentPassword, newPassword, keepSessionId } = {}) {
  const user = await AdminUser.findById(userId).select('+passwordHash')
  if (!user || !user.isActive) return null

  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw authError('Current password is incorrect')
  }

  user.passwordHash = await hashPassword(newPassword)
  await user.save()

  if (keepSessionId) {
    await AdminSession.deleteMany({ user: user._id, _id: { $ne: keepSessionId } })
  } else {
    await revokeAdminUserSessions(user._id)
  }

  return toSafeAdminUser(user)
}

export async function resetStaffPassword(userId, newPassword) {
  const staff = await AdminUser.findOne({ _id: userId, role: 'staff' })
  if (!staff) return null

  staff.passwordHash = await hashPassword(newPassword)
  await staff.save()
  await revokeAdminUserSessions(staff._id)

  return { staff: toSafeAdminUser(staff) }
}

export async function setStaffActive(userId, isActive) {
  const staff = await AdminUser.findOne({ _id: userId, role: 'staff' })
  if (!staff) return null

  staff.isActive = isActive
  await staff.save()
  if (!isActive) await revokeAdminUserSessions(staff._id)

  return toSafeAdminUser(staff)
}

export async function deleteStaffAccount(userId) {
  const staff = await AdminUser.findOne({ _id: userId, role: 'staff' })
  if (!staff) return null

  await AdminUser.deleteOne({ _id: staff._id })
  await revokeAdminUserSessions(staff._id)
  return toSafeAdminUser(staff)
}

export function isMutationMethod(method) {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(method || '').toUpperCase())
}

export function parseCookieHeader(header) {
  const cookies = {}
  if (typeof header !== 'string' || !header) return cookies

  for (const part of header.split(';')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue

    const name = part.slice(0, separator).trim()
    if (!name) continue

    const rawValue = part.slice(separator + 1).trim()
    try {
      cookies[name] = decodeURIComponent(rawValue)
    } catch {
      cookies[name] = rawValue
    }
  }

  return cookies
}

export function readSessionToken(req) {
  return parseCookieHeader(req?.headers?.cookie)[ADMIN_SESSION_COOKIE] || ''
}

function normalizeSameSite(value) {
  const sameSite = String(value ?? '').trim().toLowerCase()
  if (sameSite === 'none' || sameSite === 'strict' || sameSite === 'lax') return sameSite
  return ''
}

export function getAdminCookieSameSite() {
  const configured = normalizeSameSite(process.env.ADMIN_COOKIE_SAME_SITE)
  if (configured) return configured
  return process.env.NODE_ENV === 'production' ? 'none' : 'lax'
}

export function shouldUseSecureCookies(req) {
  const configured = String(process.env.ADMIN_COOKIE_SECURE ?? '').trim().toLowerCase()
  if (configured === 'false') return false
  if (configured === 'true') {
    if (process.env.NODE_ENV === 'production') return true
    return Boolean(req?.secure)
  }
  return process.env.NODE_ENV === 'production' || Boolean(req?.secure)
}

export function serializeSessionCookie(
  token,
  { maxAgeSeconds, secure = false, sameSite = 'lax' } = {}
) {
  const maxAge = Math.max(0, Math.floor(Number(maxAgeSeconds) || 0))
  const cookieSameSite = normalizeSameSite(sameSite)
  const sameSiteLabel = cookieSameSite.charAt(0).toUpperCase() + cookieSameSite.slice(1)
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSiteLabel}`,
    `Max-Age=${maxAge}`,
  ]
  if (secure || cookieSameSite === 'none') parts.push('Secure')
  return parts.join('; ')
}

export function clearSessionCookie({ secure = false, sameSite = 'lax' } = {}) {
  const cookieSameSite = normalizeSameSite(sameSite)
  const sameSiteLabel = cookieSameSite.charAt(0).toUpperCase() + cookieSameSite.slice(1)
  const parts = [
    `${ADMIN_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSiteLabel}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ]
  if (secure || cookieSameSite === 'none') parts.push('Secure')
  return parts.join('; ')
}
