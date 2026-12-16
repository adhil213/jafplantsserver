const DEFAULT_MESSAGE = 'Too many requests. Please try again later.'

function positiveInteger(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback
}

function defaultKeyGenerator(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

export function createRateLimiter({
  windowMs = 60_000,
  max = 300,
  maxBuckets = 10_000,
  message = DEFAULT_MESSAGE,
  keyPrefix = 'default',
  keyGenerator = defaultKeyGenerator,
  skip = () => false,
  now = Date.now,
} = {}) {
  const resolvedWindowMs = positiveInteger(windowMs, 60_000)
  const resolvedMax = positiveInteger(max, 300)
  const resolvedMaxBuckets = positiveInteger(maxBuckets, 10_000)
  const buckets = new Map()
  let overflowBucket = null

  function prune(nowMs, force = false) {
    if (!force && buckets.size < 1000) return

    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= nowMs) buckets.delete(key)
    }
  }

  function getBucket(key, nowMs) {
    let bucket = buckets.get(key)
    if (bucket && bucket.resetAt > nowMs) return bucket

    if (!bucket && buckets.size >= resolvedMaxBuckets) {
      prune(nowMs, true)
      if (buckets.size >= resolvedMaxBuckets) {
        if (!overflowBucket || overflowBucket.resetAt <= nowMs) {
          overflowBucket = { count: 0, resetAt: nowMs + resolvedWindowMs }
        }
        return overflowBucket
      }
    }

    bucket = { count: 0, resetAt: nowMs + resolvedWindowMs }
    buckets.set(key, bucket)
    return bucket
  }

  return function rateLimit(req, res, next) {
    if (req.method === 'OPTIONS' || skip(req)) return next()

    const nowMs = now()
    prune(nowMs)

    const rawKey = keyGenerator(req)
    const key = `${keyPrefix}:${rawKey || defaultKeyGenerator(req)}`
    const bucket = getBucket(key, nowMs)

    bucket.count += 1

    const remaining = Math.max(0, resolvedMax - bucket.count)
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1000))

    res.setHeader('RateLimit-Limit', String(resolvedMax))
    res.setHeader('RateLimit-Remaining', String(Math.max(0, remaining)))
    res.setHeader('RateLimit-Reset', String(retryAfter))

    if (bucket.count > resolvedMax) {
      res.setHeader('Retry-After', String(retryAfter))
      res.status(429)
      return res.json({ error: message })
    }

    return next()
  }
}

export function createRateLimiterFromEnv({
  windowEnv,
  maxEnv,
  windowMs,
  max,
  ...options
}) {
  return createRateLimiter({
    ...options,
    windowMs: positiveInteger(process.env[windowEnv], windowMs),
    max: positiveInteger(process.env[maxEnv], max),
  })
}
