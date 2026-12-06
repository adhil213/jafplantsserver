import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { Branch } from '../models/Branch.js'
import { Product } from '../models/Product.js'
import { Inventory } from '../models/Inventory.js'
import { UsedDevice } from '../models/UsedDevice.js'
import { buildCatalogue } from '../services/catalogue.js'
import {
  createInventoryItem,
  createUsedDevice,
  updateInventoryItem,
  updateUsedDevice,
} from '../services/adminProducts.js'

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
  await Inventory.create({
    product: product._id,
    branch: calicut._id,
    storage: '512GB',
    colour: 'Red',
    quantity: 1,
    priceOverridePaise: 50000,
    status: 'sold',
    isActive: false,
  })
  await Inventory.create({
    product: product._id,
    branch: calicut._id,
    storage: '512GB',
    colour: 'Green',
    quantity: 1,
    priceOverridePaise: 70000,
    status: 'reserved',
    isActive: false,
  })
  await Inventory.create({
    product: product._id,
    branch: calicut._id,
    storage: '512GB',
    colour: 'Purple',
    quantity: 1,
    status: 'transferring',
    isActive: false,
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

    assert.equal(all.total, 6)
    const newItem = all.items.find(
      (item) => item.listingType === 'new' && item.status === 'available'
    )
    assert.equal(newItem.pricePaise, 95000)
    assert.equal(newItem.availability.length, 1)
    assert.equal(newItem.availability[0].branch, `Calicut ${suffix}`)
    assert.equal(newItem.availability[0].status, 'available')
    assert.equal('imei' in newItem, false)
    assert.equal('serialNumber' in newItem, false)

    const soldNew = all.items.find(
      (item) => item.listingType === 'new' && item.storage === '512GB' && item.colour === 'Red'
    )
    assert.equal(soldNew.status, 'sold')
    assert.equal(soldNew.availability[0].status, 'sold')

    const reservedNew = all.items.find(
      (item) => item.listingType === 'new' && item.storage === '512GB' && item.colour === 'Green'
    )
    assert.equal(reservedNew.status, 'reserved')
    assert.equal(reservedNew.availability[0].status, 'reserved')

    const usedItems = all.items.filter((item) => item.listingType === 'used')
    assert.equal(usedItems.length, 3)
    assert.deepEqual(
      usedItems.map((item) => item.status).sort(),
      ['available', 'reserved', 'sold']
    )
    assert.equal(
      usedItems.every((item) => item.availability[0].status === item.status),
      true
    )
    const usedItem = usedItems[0]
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
    assert.equal(usedOnly.total, 3)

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

    const unknownBrand = await buildCatalogue({
      brand: null,
      brandSlug: `missing-brand-${suffix}`,
      sort: 'newest',
      page: 1,
      pageSize: 12,
      search: suffix,
    })
    assert.equal(unknownBrand.total, 0)
    assert.deepEqual(unknownBrand.items, [])

    await assert.rejects(
      () =>
        createInventoryItem(product._id, {
          branch: new mongoose.Types.ObjectId(),
          storage: '128GB',
          quantity: 1,
        }),
      /Branch not found/
    )
    await assert.rejects(
      () =>
        createUsedDevice(product._id, {
          branch: new mongoose.Types.ObjectId(),
          storage: '128GB',
          condition: 'Good',
          pricePaise: 50000,
        }),
      /Branch not found/
    )

    const inventoryToUpdate = await Inventory.findOne({ product: product._id })
    const usedToUpdate = await UsedDevice.findOne({ product: product._id })
    await assert.rejects(
      () => updateInventoryItem(inventoryToUpdate._id, { branch: new mongoose.Types.ObjectId() }),
      /Branch not found/
    )
    await assert.rejects(
      () => updateUsedDevice(usedToUpdate._id, { branch: new mongoose.Types.ObjectId() }),
      /Branch not found/
    )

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
