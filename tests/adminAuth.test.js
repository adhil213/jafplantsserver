import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearSessionCookie,
  createSessionToken,
  generateTemporaryPassword,
  hashPassword,
  hashSessionToken,
  isMutationMethod,
  parseCookieHeader,
  readSessionToken,
  serializeSessionCookie,
  toSafeAdminUser,
  validatePassword,
  validateUsername,
  verifyPassword,
} from '../services/adminAuth.js'
import { requireCsrf, requireSuperAdmin } from '../middleware/adminAuth.js'

function makeResponse() {
  const res = { statusCode: 200, body: null }
  res.status = (code) => {
    res.statusCode = code
    return res
  }
  res.json = (body) => {
    res.body = body
    return res
  }
  return res
}

test('admin auth passwords are hashed and verified', async () => {
  const password = 'correct horse battery staple'
  const hash = await hashPassword(password)

  assert.notEqual(hash, password)
  assert.match(hash, /^\$2[aby]\$/)
  assert.equal(await verifyPassword(password, hash), true)
  assert.equal(await verifyPassword('wrong password', hash), false)
  assert.equal(await verifyPassword(password, ''), false)
})

test('temporary passwords meet the password policy', () => {
  const passwords = new Set()
  for (let index = 0; index < 20; index += 1) {
    const password = generateTemporaryPassword()
    passwords.add(password)
    assert.equal(password.length, 18)
    assert.match(password, /[A-Z]/)
    assert.match(password, /[a-z]/)
    assert.match(password, /[0-9]/)
    assert.match(password, /[^A-Za-z0-9]/)
    assert.doesNotThrow(() => validatePassword(password))
  }
  assert.equal(passwords.size, 20)
})

test('username validation normalizes and rejects invalid values', () => {
  assert.equal(validateUsername('  Admin.User '), 'admin.user')
  assert.throws(() => validateUsername('ab'), /3-32 characters/)
  assert.throws(() => validateUsername('bad user'), /3-32 characters/)
  assert.throws(() => validateUsername('a'.repeat(33)), /3-32 characters/)
})

test('password validation enforces length and bcrypt byte limit', () => {
  assert.throws(() => validatePassword('short'), /at least 8 characters/)
  assert.throws(() => validatePassword('a'.repeat(73)), /72 bytes or fewer/)
  assert.doesNotThrow(() => validatePassword('12345678'))
  assert.doesNotThrow(() => validatePassword('long-enough-password'))
})

test('safe admin user strips password hashes', () => {
  const safe = toSafeAdminUser({
    _id: '507f1f77bcf86cd799439011',
    username: 'admin',
    passwordHash: 'secret',
    role: 'super_admin',
    isActive: true,
    lastLoginAt: null,
  })

  assert.equal(safe.id, '507f1f77bcf86cd799439011')
  assert.equal(safe.username, 'admin')
  assert.equal(safe.role, 'super_admin')
  assert.equal(safe.isActive, true)
  assert.equal(safe.lastLoginAt, null)
  assert.equal('passwordHash' in safe, false)
})

test('session tokens are random and stored only as hashes', () => {
  const token = createSessionToken()
  const otherToken = createSessionToken()

  assert.notEqual(token, otherToken)
  assert.equal(token.length, 43)
  assert.match(hashSessionToken(token), /^[a-f0-9]{64}$/)
  assert.equal(hashSessionToken(token), hashSessionToken(token))
  assert.notEqual(hashSessionToken(token), hashSessionToken(otherToken))
})

test('session cookies are HttpOnly, Lax by default, and parse correctly', () => {
  const cookie = serializeSessionCookie('token value', { maxAgeSeconds: 3600, secure: true })

  assert.match(cookie, /^jaf_admin_session=token%20value;/)
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.match(cookie, /Secure/)
  assert.match(cookie, /Max-Age=3600/)

  const parsed = parseCookieHeader('one=1; jaf_admin_session=abc123; spaced=hello%20world')
  assert.equal(parsed.one, '1')
  assert.equal(parsed.jaf_admin_session, 'abc123')
  assert.equal(parsed.spaced, 'hello world')
  assert.equal(readSessionToken({ headers: { cookie: 'jaf_admin_session=abc123' } }), 'abc123')
  assert.match(clearSessionCookie(), /Max-Age=0/)
})

test('cross-site session cookies use SameSite=None and Secure', () => {
  const cookie = serializeSessionCookie('token value', {
    maxAgeSeconds: 3600,
    secure: false,
    sameSite: 'none',
  })

  assert.match(cookie, /SameSite=None/)
  assert.match(cookie, /Secure/)

  const cleared = clearSessionCookie({ sameSite: 'none' })
  assert.match(cleared, /SameSite=None/)
  assert.match(cleared, /Secure/)
})

test('mutation detection covers write methods', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(isMutationMethod(method), true)
  }
  for (const method of ['GET', 'HEAD', 'OPTIONS']) {
    assert.equal(isMutationMethod(method), false)
  }
})

test('CSRF middleware blocks missing or wrong tokens and allows matching tokens', () => {
  let nextCalls = 0
  const next = () => {
    nextCalls += 1
  }

  function makeRequest(method, token) {
    return {
      method,
      adminSession: { csrfToken: 'csrf-token' },
      get(name) {
        return name.toLowerCase() === 'x-csrf-token' ? token : undefined
      },
    }
  }

  const getResponse = makeResponse()
  requireCsrf(makeRequest('GET'), getResponse, next)
  assert.equal(nextCalls, 1)

  const missingResponse = makeResponse()
  requireCsrf(makeRequest('POST'), missingResponse, next)
  assert.equal(missingResponse.statusCode, 403)
  assert.equal(nextCalls, 1)

  const wrongResponse = makeResponse()
  requireCsrf(makeRequest('DELETE', 'wrong'), wrongResponse, next)
  assert.equal(wrongResponse.statusCode, 403)
  assert.equal(nextCalls, 1)

  const matchingResponse = makeResponse()
  requireCsrf(makeRequest('PATCH', 'csrf-token'), matchingResponse, next)
  assert.equal(nextCalls, 2)
})

test('Super Admin middleware rejects staff and allows super admins', () => {
  let nextCalls = 0
  const next = () => {
    nextCalls += 1
  }

  const staffResponse = makeResponse()
  requireSuperAdmin({ adminUser: { role: 'staff' } }, staffResponse, next)
  assert.equal(staffResponse.statusCode, 403)
  assert.equal(nextCalls, 0)

  const superResponse = makeResponse()
  requireSuperAdmin({ adminUser: { role: 'super_admin' } }, superResponse, next)
  assert.equal(nextCalls, 1)
})
