import test from 'node:test'
import assert from 'node:assert/strict'
import { createRateLimiter } from '../lib/rateLimit.js'

function createRequest({ ip = '203.0.113.10', method = 'GET' } = {}) {
  return {
    ip,
    method,
    socket: { remoteAddress: ip },
  }
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    headers: new Map(),
    setHeader(name, value) {
      this.headers.set(name.toLowerCase(), String(value))
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('blocks requests after the configured limit', () => {
  let now = 1_000_000
  let nextCalls = 0
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 2,
    now: () => now,
  })

  for (let index = 0; index < 2; index += 1) {
    const res = createResponse()
    limiter(createRequest(), res, () => {
      nextCalls += 1
    })
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers.get('ratelimit-limit'), '2')
  }

  const blocked = createResponse()
  limiter(createRequest(), blocked, () => {
    nextCalls += 1
  })

  assert.equal(nextCalls, 2)
  assert.equal(blocked.statusCode, 429)
  assert.deepEqual(blocked.body, {
    error: 'Too many requests. Please try again later.',
  })
  assert.equal(blocked.headers.get('ratelimit-remaining'), '0')
  assert.equal(blocked.headers.get('retry-after'), '1')
})

test('allows requests again after the window resets', () => {
  let now = 1_000_000
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 1,
    now: () => now,
  })

  const first = createResponse()
  limiter(createRequest(), first, () => {})
  assert.equal(first.statusCode, 200)

  const blocked = createResponse()
  limiter(createRequest(), blocked, () => {})
  assert.equal(blocked.statusCode, 429)

  now += 1000
  const afterReset = createResponse()
  limiter(createRequest(), afterReset, () => {})
  assert.equal(afterReset.statusCode, 200)
})

test('tracks each client IP separately', () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 1, now: () => 1_000_000 })

  const first = createResponse()
  limiter(createRequest({ ip: '203.0.113.10' }), first, () => {})
  assert.equal(first.statusCode, 200)

  const otherClient = createResponse()
  limiter(createRequest({ ip: '203.0.113.11' }), otherClient, () => {})
  assert.equal(otherClient.statusCode, 200)

  const blocked = createResponse()
  limiter(createRequest({ ip: '203.0.113.10' }), blocked, () => {})
  assert.equal(blocked.statusCode, 429)
})

test('skips preflight and explicitly skipped requests', () => {
  let nextCalls = 0
  const limiter = createRateLimiter({
    windowMs: 1000,
    max: 1,
    now: () => 1_000_000,
    skip: (req) => req.path === '/health',
  })

  const preflight = createResponse()
  limiter(createRequest({ method: 'OPTIONS' }), preflight, () => {
    nextCalls += 1
  })
  assert.equal(preflight.statusCode, 200)

  const health = createResponse()
  limiter({ ...createRequest(), path: '/health' }, health, () => {
    nextCalls += 1
  })
  assert.equal(health.statusCode, 200)
  assert.equal(nextCalls, 2)
})
