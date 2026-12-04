export function createTtlCache({ ttlMs = 30_000, maxEntries = 100 } = {}) {
  const entries = new Map()
  const pending = new Map()
  let version = 0

  function get(key) {
    const entry = entries.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= Date.now()) {
      entries.delete(key)
      return undefined
    }
    return entry.value
  }

  function set(key, value) {
    if (entries.size >= maxEntries) {
      const oldestKey = entries.keys().next().value
      if (oldestKey !== undefined) entries.delete(oldestKey)
    }
    entries.set(key, { value, expiresAt: Date.now() + ttlMs })
  }

  function clear() {
    entries.clear()
    pending.clear()
    version += 1
  }

  async function wrap(key, loader) {
    const cached = get(key)
    if (cached !== undefined) return cached

    const inFlight = pending.get(key)
    if (inFlight) return inFlight

    const currentVersion = version
    const promise = Promise.resolve()
      .then(loader)
      .then((value) => {
        if (currentVersion === version) set(key, value)
        return value
      })
      .finally(() => {
        if (pending.get(key) === promise) pending.delete(key)
      })

    pending.set(key, promise)
    return promise
  }

  return { get, set, clear, wrap }
}
