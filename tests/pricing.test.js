import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveNewPricePaise,
  isNewListingAvailable,
  isUsedListingAvailable,
} from '../lib/pricing.js'

test('uses inventory price override when present', () => {
  const product = { basePricePaise: 100000 }
  const inventory = { priceOverridePaise: 90000 }
  assert.equal(resolveNewPricePaise(product, inventory), 90000)
})

test('falls back to product base price without an override', () => {
  const product = { basePricePaise: 100000 }
  assert.equal(resolveNewPricePaise(product, { priceOverridePaise: null }), 100000)
})

test('respects a zero price override instead of falling back', () => {
  const product = { basePricePaise: 100000 }
  assert.equal(resolveNewPricePaise(product, { priceOverridePaise: 0 }), 0)
})

test('new availability requires active inventory with stock', () => {
  assert.equal(isNewListingAvailable({ isActive: true, quantity: 1 }), true)
  assert.equal(isNewListingAvailable({ isActive: true, quantity: 0 }), false)
  assert.equal(isNewListingAvailable({ isActive: false, quantity: 5 }), false)
})

test('used availability only accepts available devices', () => {
  assert.equal(isUsedListingAvailable({ status: 'available' }), true)
  for (const status of ['reserved', 'sold', 'transferring']) {
    assert.equal(isUsedListingAvailable({ status }), false)
  }
})
