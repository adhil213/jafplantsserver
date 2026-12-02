import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCatalogueQuery } from '../validation/catalogueQuery.js'
import { resolvePagination } from '../lib/pagination.js'
import { buildUsedListingMatch, buildNewListingMatch } from '../services/listingFilters.js'
import { buildSearchRegex } from '../lib/search.js'

test('maps brand slugs to brand names', () => {
  assert.equal(parseCatalogueQuery({ brand: 'apple' }).brand, 'Apple')
  assert.equal(parseCatalogueQuery({ brand: 'samsung' }).brand, 'Samsung')
  assert.equal(parseCatalogueQuery({ brand: 'oneplus' }).brand, 'OnePlus')
})

test('invalid parameters fall back to safe defaults', () => {
  const query = parseCatalogueQuery({
    brand: 'nokia',
    condition: 'broken',
    sort: 'hack',
    page: '-2',
    pageSize: '999',
    minPrice: 'abc',
  })

  assert.equal(query.brand, null)
  assert.equal(query.condition, null)
  assert.equal(query.sort, 'newest')
  assert.equal(query.page, 1)
  assert.equal(query.pageSize, 12)
  assert.equal(query.minPricePaise, null)
})

test('price bounds convert rupees to paise and swap inverted ranges', () => {
  const query = parseCatalogueQuery({ minPrice: '2000', maxPrice: '1000' })
  assert.equal(query.minPricePaise, 100000)
  assert.equal(query.maxPricePaise, 200000)
})

test('pagination computes skip from page and size', () => {
  assert.deepEqual(resolvePagination({ page: 3, pageSize: 12 }), {
    page: 3,
    pageSize: 12,
    skip: 24,
  })
  assert.deepEqual(resolvePagination({ page: 0, pageSize: 0 }), {
    page: 1,
    pageSize: 12,
    skip: 0,
  })
})

test('combined filters are all applied together', () => {
  const query = parseCatalogueQuery({
    brand: 'apple',
    condition: 'used',
    storage: '256GB',
    colour: 'Blue',
    branch: 'calicut',
    minPrice: '1000',
    maxPrice: '2000',
    q: 'pro',
  })

  const usedMatch = buildUsedListingMatch(query, buildSearchRegex(query.search))
  assert.equal(usedMatch['product.brand'], 'Apple')
  assert.equal(usedMatch.storage, '256GB')
  assert.equal(usedMatch.colour, 'Blue')
  assert.equal(usedMatch['branch.slug'], 'calicut')
  assert.deepEqual(usedMatch.pricePaise, { $gte: 100000, $lte: 200000 })
  assert.equal(usedMatch.$or.length, 3)

  const newMatch = buildNewListingMatch(query, buildSearchRegex(query.search))
  assert.deepEqual(newMatch.resolvedPricePaise, { $gte: 100000, $lte: 200000 })
})
