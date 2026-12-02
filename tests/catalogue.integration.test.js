import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { Branch } from '../models/Branch.js'
import { Product } from '../models/Product.js'
import { Inventory } from '../models/Inventory.js'
import { UsedDevice } from '../models/UsedDevice.js'
import { buildCatalogue } from '../services/catalogue.js'

const uri = process.env.TEST_MONGODB_URI
const enabled = Boolean(uri)

test('catalogue integration: availability, pricing, filters, pagination', { skip: !enabled }, async () => {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  const suffix = Date.now()

  const calicut = await Branch.create({
    name: `Calicut ${suffix}`,
    slug: `calicut-${suffix}`,
    active: true,
  })
  const hidden = await Branch.create({
    name: `Hidden ${suffix}`,
    slug: `hidden-${suffix}`,
    active: false,
  })
  const product = await Product.create({
    brand: 'Apple',
    model: `iPhone Test ${suffix}`,
    name: `iPhone Test ${suffix}`,
    slug: `iphone-test-${suffix}`,
    basePricePaise: 100000,
    isActive: true,
  })

  await Inventory.create({
    product: product._id,
    branch: calicut._id,
    storage: '256GB',
    colour: 'Blue',
    quantity: 2,
    priceOverridePaise: 95000,
    isActive: true,
  })
  await Inventory.create({
    product: product._id,
    branch: calicut._id,
    storage: '256GB',
    colour: 'Blue',
    quantity: 0,
    isActive: true,
  })
  await Inventory.create({
    product: product._id,
    branch: hidden._id,
    storage: '256GB',
    colour: 'Blue',
    quantity: 5,
    isActive: true,
  })

  for (const status of ['available', 'sold', 'reserved', 'transferring']) {
    await UsedDevice.create({
      product: product._id,
      branch: calicut._id,
      storage: '128GB',
      colour: 'Black',
      condition: 'Good',
      batteryHealth: 85,
      pricePaise: 60000,
      status,
      imei: `imei-${status}-${suffix}`,
      serialNumber: `serial-${status}-${suffix}`,
      fingerprint: `fp-${status}-${suffix}`,
    })
  }

  try {
    const all = await buildCatalogue({
      sort: 'price_asc',
      page: 1,
      pageSize: 12,
      search: suffix,
    })

    assert.equal(all.total, 2)
    const newItem = all.items.find((item) => item.listingType === 'new')
    assert.equal(newItem.pricePaise, 95000)
    assert.equal(newItem.availability.length, 1)
    assert.equal(newItem.availability[0].branch, `Calicut ${suffix}`)
    assert.equal('imei' in newItem, false)
    assert.equal('serialNumber' in newItem, false)

    const usedItem = all.items.find((item) => item.listingType === 'used')
    assert.equal(usedItem.batteryHealth, 85)
    assert.equal('imei' in usedItem, false)
    assert.equal('fingerprint' in usedItem, false)

    const usedOnly = await buildCatalogue({
      condition: 'used',
      sort: 'newest',
      page: 1,
      pageSize: 12,
      search: suffix,
    })
    assert.equal(usedOnly.total, 1)

    const filtered = await buildCatalogue({
      condition: 'new',
      storage: '256GB',
      colour: 'Blue',
      branch: `calicut-${suffix}`,
      sort: 'price_asc',
      page: 1,
      pageSize: 12,
      search: suffix,
    })
    assert.equal(filtered.total, 1)

    const pageOne = await buildCatalogue({ sort: 'price_asc', page: 1, pageSize: 1, search: suffix })
    const pageTwo = await buildCatalogue({ sort: 'price_asc', page: 2, pageSize: 1, search: suffix })
    assert.equal(pageOne.items.length, 1)
    assert.equal(pageTwo.items.length, 1)
    assert.notEqual(pageOne.items[0].id, pageTwo.items[0].id)
  } finally {
    await Inventory.deleteMany({ product: product._id })
    await UsedDevice.deleteMany({ product: product._id })
    await Product.deleteOne({ _id: product._id })
    await Branch.deleteMany({ _id: { $in: [calicut._id, hidden._id] } })
    await mongoose.disconnect()
  }
})
