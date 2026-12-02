import test from 'node:test'
import assert from 'node:assert/strict'
import { escapeRegex, buildSearchRegex } from '../lib/search.js'

test('escapes regex metacharacters', () => {
  assert.equal(escapeRegex('iPhone 15 (Pro).*'), 'iPhone 15 \\(Pro\\)\\.\\*')
})

test('empty and whitespace searches produce no regex', () => {
  assert.equal(buildSearchRegex(''), null)
  assert.equal(buildSearchRegex('   '), null)
  assert.equal(buildSearchRegex(undefined), null)
})

test('search is case-insensitive', () => {
  const regex = buildSearchRegex('iphone')
  assert.equal(regex.test('iPhone 15 Pro'), true)
})

test('user input cannot inject wildcard behaviour', () => {
  const regex = buildSearchRegex('.*')
  assert.equal(regex.test('.* literal'), true)
  assert.equal(regex.test('anything else'), false)
})
