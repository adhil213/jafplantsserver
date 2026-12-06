import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_FEATURED_PRODUCTS,
  normalizeFeaturedProductIds,
  pickFeaturedListing,
} from '../services/homeFeatured.js'

const ids = [
  '507f1f77bcf86cd799439011',
  '507f1f77bcf86cd799439012',
  '507f1f77bcf86cd799439013',
  '507f1f77bcf86cd799439014',
  '507f1f77bcf86cd799439015',
  '507f1f77bcf86cd799439016',
]

test('normalizes featured product IDs while preserving order', () => {
  assert.deepEqual(
    normalizeFeaturedProductIds([ids[1], ids[0], ids[1], null, '']),
    [ids[1], ids[0]]
  )
})

test('rejects more than the featured product limit', () => {
  assert.throws(
    () => normalizeFeaturedProductIds(ids.slice(0, MAX_FEATURED_PRODUCTS + 1)),
    /up to 5 featured products/
  )
})

test('rejects invalid featured product IDs', () => {
  assert.throws(() => normalizeFeaturedProductIds(['not-an-id']), /invalid/)
})

test('requires featured product IDs to be a list', () => {
  assert.throws(() => normalizeFeaturedProductIds(ids[0]), /list/)
})

test('picks the cheapest available listing first', () => {
  const listing = pickFeaturedListing([
    { id: 'sold', status: 'sold', pricePaise: 100 },
    { id: 'reserved', status: 'reserved', pricePaise: 50 },
    { id: 'available-high', status: 'available', pricePaise: 500 },
    { id: 'available-low', status: 'available', pricePaise: 200 },
  ])

  assert.equal(listing.id, 'available-low')
})

test('falls back to reserved then sold listings', () => {
  assert.equal(
    pickFeaturedListing([
      { id: 'sold', status: 'sold', pricePaise: 100 },
      { id: 'reserved', status: 'reserved', pricePaise: 300 },
    ]).id,
    'reserved'
  )
  assert.equal(pickFeaturedListing([{ id: 'sold', status: 'sold' }]).id, 'sold')
  assert.equal(pickFeaturedListing([]), null)
})
