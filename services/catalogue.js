import mongoose from 'mongoose'
import { Branch } from '../models/Branch.js'
import { Inventory } from '../models/Inventory.js'
import { Brand } from '../models/Brand.js'
import { Product } from '../models/Product.js'
import { UsedDevice } from '../models/UsedDevice.js'
import { createTtlCache } from '../lib/cache.js'
import { buildSearchRegex } from '../lib/search.js'
import { resolvePagination } from '../lib/pagination.js'
import { buildNewListingMatch, buildUsedListingMatch } from './listingFilters.js'

const catalogueCache = createTtlCache({ ttlMs: 10_000, maxEntries: 100 })
const facetsCache = createTtlCache({ ttlMs: 30_000, maxEntries: 4 })
const detailCache = createTtlCache({ ttlMs: 15_000, maxEntries: 100 })

export function clearCatalogueCache() {
  catalogueCache.clear()
  facetsCache.clear()
  detailCache.clear()
}

const PUBLIC_LISTING_PROJECT = {
  _id: 0,
  listingKey: 1,
  listingType: 1,
  productId: 1,
  brand: 1,
  model: 1,
  name: 1,
  slug: 1,
  code: 1,
  storage: 1,
  ram: 1,
  colour: 1,
  pricePaise: 1,
  basePricePaise: 1,
  discount: 1,
  availability: 1,
  status: 1,
  createdAt: 1,
  image: 1,
  condition: 1,
  batteryHealth: 1,
  cycleCount: 1,
  deviceCondition: 1,
}

const productLookup = {
  $lookup: {
    from: Product.collection.name,
    localField: 'product',
    foreignField: '_id',
    as: 'product',
  },
}

const branchLookup = {
  $lookup: {
    from: Branch.collection.name,
    localField: 'branch',
    foreignField: '_id',
    as: 'branch',
  },
}

function firstImageUrlExpression(path) {
  return {
    $let: {
      vars: { image: { $arrayElemAt: [path, 0] } },
      in: {
        $cond: [{ $eq: [{ $type: '$$image' }, 'object'] }, '$$image.url', '$$image'],
      },
    },
  }
}

function imageUrl(image) {
  if (!image) return null
  return typeof image === 'string' ? image : image.url || null
}

function firstImageUrl(images) {
  if (!Array.isArray(images) || images.length === 0) return null
  return imageUrl(images[0])
}

function newListingPipeline(query, searchRegex) {
  return [
    {
      $match: {
        $or: [
          { status: 'available', isActive: true, quantity: { $gt: 0 } },
          { status: { $in: ['reserved', 'sold'] } },
          { status: { $exists: false }, isActive: true, quantity: { $gt: 0 } },
        ],
      },
    },
    productLookup,
    { $unwind: '$product' },
    { $match: { 'product.isActive': true } },
    branchLookup,
    { $unwind: '$branch' },
    { $match: { 'branch.active': true } },
    {
      $addFields: {
        resolvedStatus: {
          $ifNull: ['$status', { $cond: ['$isActive', 'available', 'transferring'] }],
        },
        resolvedPricePaise: {
          $ifNull: ['$priceOverridePaise', '$product.basePricePaise'],
        },
      },
    },
    { $match: buildNewListingMatch(query, searchRegex) },
    {
      $group: {
        _id: {
          product: '$product._id',
          storage: '$storage',
          ram: '$ram',
          colour: '$colour',
        },
        listingType: { $first: 'new' },
        product: { $first: '$product' },
        storage: { $first: '$storage' },
        ram: { $first: '$ram' },
        colour: { $first: '$colour' },
        condition: { $first: '$condition' },
        batteryHealth: { $first: '$batteryHealth' },
        cycleCount: { $first: '$cycleCount' },
        availability: {
          $push: {
            branch: '$branch.name',
            branchSlug: '$branch.slug',
            whatsappNumber: '$branch.whatsappNumber',
            locationText: '$branch.locationText',
            locationUrl: '$branch.locationUrl',
            pricePaise: '$resolvedPricePaise',
            status: '$resolvedStatus',
          },
        },
        statuses: { $addToSet: '$resolvedStatus' },
        pricePaise: { $min: '$resolvedPricePaise' },
        createdAt: { $max: '$createdAt' },
      },
    },
    {
      $addFields: {
        status: {
          $switch: {
            branches: [
              {
                case: { $in: ['available', '$statuses'] },
                then: 'available',
              },
              {
                case: { $in: ['reserved', '$statuses'] },
                then: 'reserved',
              },
            ],
            default: 'sold',
          },
        },
        availablePricePaise: {
          $cond: [
            { $in: ['available', '$statuses'] },
            {
              $min: {
                $map: {
                  input: {
                    $filter: {
                      input: '$availability',
                      as: 'entry',
                      cond: { $eq: ['$$entry.status', 'available'] },
                    },
                  },
                  as: 'entry',
                  in: '$$entry.pricePaise',
                },
              },
            },
            '$pricePaise',
          ],
        },
        availability: {
          $sortArray: { input: '$availability', sortBy: { branch: 1 } },
        },
      },
    },
    {
      $project: {
        ...PUBLIC_LISTING_PROJECT,
        pricePaise: { $ifNull: ['$availablePricePaise', '$pricePaise'] },
        listingKey: {
          $concat: [
            { $toString: '$_id.product' },
            '|',
            { $ifNull: ['$_id.storage', ''] },
            '|',
            { $ifNull: ['$_id.ram', ''] },
            '|',
            { $ifNull: ['$_id.colour', ''] },
          ],
        },
        productId: '$_id.product',
        brand: '$product.brand',
        model: '$product.model',
        name: '$product.name',
        slug: '$product.slug',
        code: '$product.code',
        ram: '$ram',
        basePricePaise: '$product.basePricePaise',
        discount: { $ifNull: ['$product.discount', 0] },
        image: { $ifNull: [firstImageUrlExpression('$product.images'), null] },
        condition: { $literal: 'Brand new' },
        batteryHealth: { $ifNull: ['$batteryHealth', 100] },
        cycleCount: { $ifNull: ['$cycleCount', 0] },
        deviceCondition: { $ifNull: ['$condition', 'New'] },
      },
    },
  ]
}

function usedListingPipeline(query, searchRegex) {
  return [
    { $match: { status: { $in: ['available', 'reserved', 'sold'] } } },
    productLookup,
    { $unwind: '$product' },
    { $match: { 'product.isActive': true } },
    branchLookup,
    { $unwind: '$branch' },
    { $match: { 'branch.active': true } },
    { $match: buildUsedListingMatch(query, searchRegex) },
    {
      $project: {
        ...PUBLIC_LISTING_PROJECT,
        listingKey: { $toString: '$_id' },
        listingType: { $literal: 'used' },
        productId: '$product._id',
        brand: '$product.brand',
        model: '$product.model',
        name: '$product.name',
        slug: '$product.slug',
        code: '$product.code',
        ram: '$ram',
        basePricePaise: '$product.basePricePaise',
        discount: { $ifNull: ['$product.discount', 0] },
        image: {
          $ifNull: [
            firstImageUrlExpression('$images'),
            firstImageUrlExpression('$product.images'),
          ],
        },
        condition: { $literal: 'Pre-owned' },
        deviceCondition: '$condition',
        availability: [
          {
            branch: '$branch.name',
            branchSlug: '$branch.slug',
            whatsappNumber: '$branch.whatsappNumber',
            locationText: '$branch.locationText',
            locationUrl: '$branch.locationUrl',
            pricePaise: '$pricePaise',
            status: '$status',
          },
        ],
      },
    },
  ]
}

function sortStage(sort) {
  const tie = {
    brand: 1,
    name: 1,
    storage: 1,
    ram: 1,
    colour: 1,
    listingKey: 1,
  }
  switch (sort) {
    case 'price_asc':
      return { pricePaise: 1, ...tie }
    case 'price_desc':
      return { pricePaise: -1, ...tie }
    case 'name':
      return { name: 1, brand: 1, storage: 1, ram: 1, colour: 1, listingKey: 1 }
    default:
      return { createdAt: -1, listingKey: 1 }
  }
}

function toPublicListing(item) {
  return {
    id: item.listingKey,
    listingType: item.listingType,
    productId: String(item.productId),
    brand: item.brand,
    model: item.model,
    name: item.name,
    slug: item.slug,
    code: item.code ?? null,
    storage: item.storage,
    ram: item.ram || '',
    colour: item.colour || '',
    condition: item.condition,
    deviceCondition: item.deviceCondition ?? null,
    batteryHealth: item.batteryHealth ?? null,
    cycleCount: item.cycleCount ?? null,
    pricePaise: item.pricePaise,
    status: ['reserved', 'sold'].includes(item.status) ? item.status : 'available',
    availability: (item.availability || []).map((entry) => ({
      branch: entry.branch,
      branchSlug: entry.branchSlug,
      whatsappNumber: entry.whatsappNumber || '',
      locationText: entry.locationText || '',
      locationUrl: entry.locationUrl || '',
      pricePaise: entry.pricePaise,
      status: ['reserved', 'sold'].includes(entry.status) ? entry.status : 'available',
    })),
    image: item.image ?? null,
    createdAt: item.createdAt,
  }
}

async function resolveBrandName(slug) {
  if (!slug) return null
  const brand = await Brand.findOne({ slug, active: true }).select('name').lean()
  return brand?.name || null
}

export async function buildCatalogue(query) {
  const cacheKey = JSON.stringify(query)
  return catalogueCache.wrap(cacheKey, () => loadCatalogue(query))
}

async function loadCatalogue(query) {
  const brand = query.brand || (await resolveBrandName(query.brandSlug))
  if (query.brandSlug && !brand) {
    const { page, pageSize } = resolvePagination(query)
    return { items: [], page, pageSize, total: 0, totalPages: 0 }
  }

  const filters = brand === query.brand ? query : { ...query, brand }
  const searchRegex = buildSearchRegex(filters.search)
  const { page, pageSize, skip } = resolvePagination(filters)
  const newPipeline = newListingPipeline(filters, searchRegex)
  const usedPipeline = usedListingPipeline(filters, searchRegex)

  let collection
  let pipeline

  if (query.condition === 'used') {
    collection = UsedDevice
    pipeline = usedPipeline
  } else {
    collection = Inventory
    pipeline = newPipeline
    if (query.condition !== 'new') {
      pipeline = [
        ...newPipeline,
        { $unionWith: { coll: UsedDevice.collection.name, pipeline: usedPipeline } },
      ]
    }
  }

  const [result] = await collection
    .aggregate([
      ...pipeline,
      {
        $facet: {
          items: [{ $sort: sortStage(query.sort) }, { $skip: skip }, { $limit: pageSize }],
          total: [{ $count: 'count' }],
        },
      },
    ])
    .exec()

  const total = result?.total?.[0]?.count ?? 0

  return {
    items: (result?.items ?? []).map(toPublicListing),
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  }
}

function storageRank(storage) {
  const match = /^(\d+(?:\.\d+)?)\s*(TB|GB)$/i.exec(String(storage).trim())
  if (!match) return Number.MAX_SAFE_INTEGER
  const value = Number(match[1])
  return /TB/i.test(match[2]) ? value * 1024 : value
}

function uniqueBySlug(branches) {
  const map = new Map()
  for (const branch of branches) {
    if (branch?.slug && !map.has(branch.slug)) map.set(branch.slug, branch)
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export async function getCatalogueFacets() {
  return facetsCache.wrap('all', loadCatalogueFacets)
}

async function loadCatalogueFacets() {
  const [newResult, usedResult, activeBranches] = await Promise.all([
    Inventory.aggregate([
      {
        $match: {
          $or: [
            { status: 'available', isActive: true, quantity: { $gt: 0 } },
            { status: { $in: ['reserved', 'sold'] } },
            { status: { $exists: false }, isActive: true, quantity: { $gt: 0 } },
          ],
        },
      },
      productLookup,
      { $unwind: '$product' },
      { $match: { 'product.isActive': true } },
      branchLookup,
      { $unwind: '$branch' },
      { $match: { 'branch.active': true } },
      {
        $addFields: {
          resolvedPricePaise: {
            $ifNull: ['$priceOverridePaise', '$product.basePricePaise'],
          },
        },
      },
      {
        $group: {
          _id: null,
          brands: { $addToSet: '$product.brand' },
          storages: { $addToSet: '$storage' },
          rams: { $addToSet: '$ram' },
          colours: { $addToSet: '$colour' },
          branches: {
            $addToSet: {
              name: '$branch.name',
              slug: '$branch.slug',
              whatsappNumber: '$branch.whatsappNumber',
            },
          },
          minPricePaise: { $min: '$resolvedPricePaise' },
          maxPricePaise: { $max: '$resolvedPricePaise' },
        },
      },
    ]).exec(),
    UsedDevice.aggregate([
      { $match: { status: { $in: ['available', 'reserved', 'sold'] } } },
      productLookup,
      { $unwind: '$product' },
      { $match: { 'product.isActive': true } },
      branchLookup,
      { $unwind: '$branch' },
      { $match: { 'branch.active': true } },
      {
        $group: {
          _id: null,
          brands: { $addToSet: '$product.brand' },
          storages: { $addToSet: '$storage' },
          rams: { $addToSet: '$ram' },
          colours: { $addToSet: '$colour' },
          branches: {
            $addToSet: {
              name: '$branch.name',
              slug: '$branch.slug',
              whatsappNumber: '$branch.whatsappNumber',
            },
          },
          minPricePaise: { $min: '$pricePaise' },
          maxPricePaise: { $max: '$pricePaise' },
        },
      },
    ]).exec(),
    Branch.find({ active: true }).select('name slug whatsappNumber').lean(),
  ])

  const newFacet = newResult[0]
  const usedFacet = usedResult[0]

  const brands = new Set([...(newFacet?.brands ?? []), ...(usedFacet?.brands ?? [])])
  const storages = new Set([...(newFacet?.storages ?? []), ...(usedFacet?.storages ?? [])])
  const rams = new Set([...(newFacet?.rams ?? []), ...(usedFacet?.rams ?? [])])
  const colours = new Set([...(newFacet?.colours ?? []), ...(usedFacet?.colours ?? [])])
  const branches = uniqueBySlug([
    ...(newFacet?.branches ?? []),
    ...(usedFacet?.branches ?? []),
    ...activeBranches,
  ])

  const minPrices = [newFacet?.minPricePaise, usedFacet?.minPricePaise].filter(
    (value) => value != null
  )
  const maxPrices = [newFacet?.maxPricePaise, usedFacet?.maxPricePaise].filter(
    (value) => value != null
  )

  return {
    brands: [...brands].filter(Boolean).sort((a, b) => a.localeCompare(b)),
    storages: [...storages]
      .filter((storage) => storage)
      .sort((a, b) => storageRank(a) - storageRank(b)),
    rams: [...rams]
      .filter((ram) => ram)
      .sort((a, b) => storageRank(a) - storageRank(b)),
    colours: [...colours]
      .filter((colour) => colour)
      .sort((a, b) => a.localeCompare(b)),
    branches,
    priceRange:
      minPrices.length && maxPrices.length
        ? { minPaise: Math.min(...minPrices), maxPaise: Math.max(...maxPrices) }
        : null,
  }
}

export async function getProductDetail(productId) {
  if (!mongoose.isValidObjectId(productId)) return null
  return detailCache.wrap(productId, () => loadProductDetail(productId))
}

async function loadProductDetail(productId) {
  const product = await Product.findOne({ _id: productId, isActive: true })
    .select('code brand model name slug basePricePaise discount images description display displayType camera bajajFinanceAvailable deliveryAvailable createdAt')
    .lean()

  if (!product) return null

  const [inventory, used] = await Promise.all([
    Inventory.find({
      product: product._id,
      $or: [
        { status: 'available', isActive: true, quantity: { $gt: 0 } },
        { status: { $in: ['reserved', 'sold'] } },
        { status: { $exists: false }, isActive: true, quantity: { $gt: 0 } },
      ],
    })
      .populate({
        path: 'branch',
        match: { active: true },
        select: 'name slug whatsappNumber locationText locationUrl',
      })
      .lean(),
    UsedDevice.find({
      product: product._id,
      status: { $in: ['available', 'reserved', 'sold'] },
    })
      .populate({
        path: 'branch',
        match: { active: true },
        select: 'name slug whatsappNumber locationText locationUrl',
      })
      .select('storage ram colour condition batteryHealth cycleCount pricePaise images createdAt status')
      .lean(),
  ])

  const newGroups = new Map()
  for (const item of inventory) {
    if (!item.branch) continue
    const status = item.status || (item.isActive ? 'available' : 'transferring')
    if (!['available', 'reserved', 'sold'].includes(status)) continue

    const key = `${item.storage}|${item.ram || ''}|${item.colour || ''}`
    const price =
      item.priceOverridePaise != null ? item.priceOverridePaise : product.basePricePaise
    const group = newGroups.get(key) ?? {
      id: `new-${item._id}`,
      listingType: 'new',
      storage: item.storage,
      ram: item.ram || '',
      colour: item.colour || '',
      condition: 'Brand new',
      deviceCondition: item.condition || 'New',
      batteryHealth: item.batteryHealth ?? 100,
      cycleCount: item.cycleCount ?? 0,
      pricePaise: price,
      availablePricePaise: null,
      statuses: new Set(),
      availability: [],
      createdAt: item.createdAt,
      image: null,
    }
    group.availability.push({
      branch: item.branch.name,
      branchSlug: item.branch.slug,
      whatsappNumber: item.branch.whatsappNumber || '',
      locationText: item.branch.locationText || '',
      locationUrl: item.branch.locationUrl || '',
      pricePaise: price,
      status,
    })
    group.statuses.add(status)
    if (status === 'available' && (group.availablePricePaise == null || price < group.availablePricePaise)) {
      group.availablePricePaise = price
    }
    if (price < group.pricePaise) group.pricePaise = price
    newGroups.set(key, group)
  }

  const newListings = [...newGroups.values()].map((group) => {
    const status = group.statuses.has('available')
      ? 'available'
      : group.statuses.has('reserved')
        ? 'reserved'
        : 'sold'
    const { statuses, availablePricePaise, ...listing } = group
    return {
      ...listing,
      status,
      pricePaise: availablePricePaise ?? group.pricePaise,
    }
  })

  const usedListings = used
    .filter((item) => item.branch)
    .map((item) => ({
      id: `used-${item._id}`,
      listingType: 'used',
      storage: item.storage,
      ram: item.ram || '',
      colour: item.colour || '',
      condition: 'Pre-owned',
      deviceCondition: item.condition,
      batteryHealth: item.batteryHealth ?? null,
      cycleCount: item.cycleCount ?? null,
      pricePaise: item.pricePaise,
      status: item.status,
      availability: [
        {
          branch: item.branch.name,
          branchSlug: item.branch.slug,
          whatsappNumber: item.branch.whatsappNumber || '',
          locationText: item.branch.locationText || '',
          locationUrl: item.branch.locationUrl || '',
          pricePaise: item.pricePaise,
          status: item.status,
        },
      ],
      createdAt: item.createdAt,
      image: item.images?.[0] || null,
    }))

  const listings = [...newListings, ...usedListings].map((listing) => ({
    ...listing,
    productId: String(product._id),
    brand: product.brand,
    model: product.model,
    discount: product.discount || 0,
    basePricePaise: product.basePricePaise,
    name: product.name,
    slug: product.slug,
    code: product.code || null,
    image: listing.image || firstImageUrl(product.images),
  }))

  return {
    product: {
      id: String(product._id),
      code: product.code || null,
      brand: product.brand,
      model: product.model,
      name: product.name,
      slug: product.slug,
      basePricePaise: product.basePricePaise,
      discount: product.discount || 0,
      images: (product.images || []).map(imageUrl).filter(Boolean),
      description: product.description || '',
      display: product.display || '',
      displayType: product.displayType || '',
      camera: product.camera || '',
      bajajFinanceAvailable: Boolean(product.bajajFinanceAvailable),
      deliveryAvailable: Boolean(product.deliveryAvailable),
    },
    listings,
  }
}
