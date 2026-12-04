const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export function normalizeOrigin(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (text === '*') return '*'

  try {
    const url = new URL(text)
    return `${url.protocol}//${url.host}`.toLowerCase()
  } catch {
    return text.replace(/\/+$/, '').toLowerCase()
  }
}

export function parseAllowedOrigins(value) {
  const origins = String(value ?? '*')
    .split(',')
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean)

  return origins.length > 0 ? [...new Set(origins)] : ['*']
}

function originVariants(origin) {
  const variants = new Set([origin])

  try {
    const url = new URL(origin)
    const hostname = url.hostname.toLowerCase()
    const port = url.port ? `:${url.port}` : ''
    const alternateHostname = hostname.startsWith('www.')
      ? hostname.slice(4)
      : `www.${hostname}`

    variants.add(`${url.protocol}//${alternateHostname}${port}`)

    if (LOOPBACK_HOSTS.has(hostname)) {
      for (const loopbackHost of LOOPBACK_HOSTS) {
        variants.add(`${url.protocol}//${loopbackHost}${port}`)
      }
    }
  } catch {
    return variants
  }

  return variants
}

export function resolveCorsOrigin(origin, allowedOrigins) {
  if (allowedOrigins.includes('*')) return '*'
  if (!origin) return allowedOrigins[0] ?? ''

  const normalizedOrigin = normalizeOrigin(origin)
  if (!normalizedOrigin) return ''

  const variants = originVariants(normalizedOrigin)
  for (const variant of variants) {
    if (allowedOrigins.includes(variant)) return origin
  }

  return ''
}
