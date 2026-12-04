import test from 'node:test'
import assert from 'node:assert/strict'
import { createTtlCache } from '../lib/cache.js'

test('caches loader results until cleared', async () => {
  const cache = createTtlCache({ ttlMs: 60_000 })
  let calls = 0
  const loader = async () => {
    calls += 1
    return { value: calls }
  }

  assert.deepEqual(await cache.wrap('key', loader), { value: 1 })
  assert.deepEqual(await cache.wrap('key', loader), { value: 1 })
  assert.equal(calls, 1)

  cache.clear()
  assert.deepEqual(await cache.wrap('key', loader), { value: 2 })
  assert.equal(calls, 2)
})

test('deduplicates concurrent loader calls for the same key', async () => {
  const cache = createTtlCache({ ttlMs: 60_000 })
  let calls = 0
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const loader = async () => {
    calls += 1
    await gate
    return calls
  }

  const first = cache.wrap('key', loader)
  const second = cache.wrap('key', loader)
  release()

  assert.deepEqual(await Promise.all([first, second]), [1, 1])
  assert.equal(calls, 1)
})

test('evicts the oldest entry when maxEntries is reached', async () => {
  const cache = createTtlCache({ ttlMs: 60_000, maxEntries: 2 })

  await cache.wrap('first', async () => 'first-value')
  await cache.wrap('second', async () => 'second-value')
  await cache.wrap('third', async () => 'third-value')

  assert.equal(cache.get('first'), undefined)
  assert.equal(cache.get('second'), 'second-value')
  assert.equal(cache.get('third'), 'third-value')
})
