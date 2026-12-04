import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeOrigin,
  parseAllowedOrigins,
  resolveCorsOrigin,
} from '../lib/cors.js'

test('normalizes configured origins and removes trailing slashes', () => {
  assert.equal(normalizeOrigin(' https://JAFPlanet.com/ '), 'https://jafplanet.com')
  assert.deepEqual(
    parseAllowedOrigins(' https://jafplanet.com/ , http://localhost:5173/ '),
    ['https://jafplanet.com', 'http://localhost:5173']
  )
})

test('allows matching origins and rejects unknown origins', () => {
  const allowed = parseAllowedOrigins('https://jafplanet.com')

  assert.equal(resolveCorsOrigin('https://jafplanet.com', allowed), 'https://jafplanet.com')
  assert.equal(resolveCorsOrigin('https://evil.example', allowed), '')
})

test('keeps wildcard behavior', () => {
  const allowed = parseAllowedOrigins('*')

  assert.equal(resolveCorsOrigin('https://anything.example', allowed), '*')
})

test('accepts www and non-www versions of the same domain', () => {
  const allowed = parseAllowedOrigins('https://jafplanet.com')

  assert.equal(resolveCorsOrigin('https://www.jafplanet.com', allowed), 'https://www.jafplanet.com')
})

test('accepts localhost and loopback during development', () => {
  const allowed = parseAllowedOrigins('http://localhost:5173')

  assert.equal(resolveCorsOrigin('http://127.0.0.1:5173', allowed), 'http://127.0.0.1:5173')
})

test('uses the configured origin when a request has no Origin header', () => {
  const allowed = parseAllowedOrigins('https://jafplanet.com')

  assert.equal(resolveCorsOrigin(undefined, allowed), 'https://jafplanet.com')
})
