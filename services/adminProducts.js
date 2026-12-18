import mongoose from 'mongoose'
import { Branch } from '../models/Branch.js'
import { Brand } from '../models/Brand.js'
import { HomeFeatured } from '../models/HomeFeatured.js'
import { Inventory } from '../models/Inventory.js'
import { Product } from '../models/Product.js'
import { UsedDevice } from '../models/UsedDevice.js'
import { clearCatalogueCache } from './catalogue.js'
import { deleteCloudinaryImage, getCloudinaryPublicId, isAllowedProductImagePublicId } from './cloudinary.js'

const PRODUCT_FIELDS = [
  'code',
  'category',
  'brand',
  'model',
  'name',
  'slug',
  'basePricePaise',
  'discount',
  'images',
  'description',
  'display',
  'displayType',
  'camera',
  'bajajFinanceAvailable',
  'deliveryAvailable',
  'isActive',
]

const INVENTORY_FIELDS = [
  'branch',
  'storage',
  'ram',
  'colour',
  'condition',
  'batteryHealth',
  'cycleCount',
  'quantity',
  'priceOverridePaise',
  'isActive',
  'status',
]

const USED_DEVICE_FIELDS = [
  'branch',
  'storage',
  'ram',
  'colour',
  'condition',
  'batteryHealth',
  'cycleCount',
  'pricePaise',
  'status',
  'images',
]

const ADMIN_CACHE_TTL_MS = 30_000

function createCache() {
  return { data: null, expiresAt: 0, promise: null, version: 0 }
}

const productsCache = createCache()
const branchesCache = createCache()
const brandsCache = createCache()

function invalidateAdminCache() {
  for (const cache of [productsCache, branchesCache, brandsCache]) {
    cache.data = null
    cache.expiresAt = 0
    cache.promise = null
    cache.version += 1
  }
  clearCatalogueCache()
}

function refreshCache(cache, loader, ttl) {
  if (cache.promise) return cache.promise

  const version = cache.version
  const promise = loader()
    .then((data) => {
      if (cache.version === version) {
        cache.data = data
        cache.expiresAt = Date.now() + ttl
      }
      return data
    })
    .catch((error) => {
      if (cache.data) return cache.data
      throw error
    })
    .finally(() => {
      if (cache.promise === promise) cache.promise = null
    })

  cache.promise = promise
  return promise
}

async function withCache(cache, loader, ttl) {
  if (cache.data) {
    if (Date.now() >= cache.expiresAt) void refreshCache(cache, loader, ttl)
    return cache.data
  }

  return refreshCache(cache, loader, ttl)
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function toImageAsset(image) {
  if (!image) return null
  if (typeof image === 'string') {
    const url = image.trim()
    return url ? { url, publicId: getCloudinaryPublicId(url) } : null
  }

  const url = String(image.url ?? '').trim()
  if (!url) return null

  return {
    url,
    publicId: String(image.publicId ?? '').trim() || getCloudinaryPublicId(url),
  }
}

function normalizeProductImages(images) {
  if (!Array.isArray(images)) return []

  return images.map(toImageAsset).filter(Boolean)
}

function collectImagePublicIds(images = []) {
  const ids = (Array.isArray(images) ? images : [])
    .map((image) => toImageAsset(image)?.publicId)
    .filter(Boolean)
    .map((publicId) => String(publicId).trim())
    .filter((publicId) => isAllowedProductImagePublicId(publicId))

  return [...new Set(ids)]
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function isAdminImageInUse(publicId) {
  const value = String(publicId ?? '').trim()
  if (!value) return false

  const urlPattern = new RegExp(`${escapeRegExp(value)}(?:\\.(?:jpe?g|png|webp|gif|avif))?$`, 'i')
  const [
    usedByProductPublicId,
    usedByProductUrl,
    usedByUsedDevicePublicId,
    usedByUsedDeviceUrl,
  ] = await Promise.all([
    Product.exists({ 'images.publicId': value }),
    Product.exists({ 'images.url': { $regex: urlPattern } }),
    UsedDevice.exists({ 'images.publicId': value }),
    UsedDevice.exists({ images: { $regex: urlPattern } }),
  ])

  return Boolean(
    usedByProductPublicId ||
    usedByProductUrl ||
    usedByUsedDevicePublicId ||
    usedByUsedDeviceUrl
  )
}

export async function deleteUnusedCloudinaryImage(publicId) {
  const value = String(publicId ?? '').trim()
  if (!value || !isAllowedProductImagePublicId(value)) return false
  if (await isAdminImageInUse(value)) return false

  await deleteCloudinaryImage(value)
  return true
}

async function deleteUnusedCloudinaryImages(publicIds = []) {
  const uniqueIds = [...new Set(publicIds.map((id) => String(id ?? '').trim()).filter(Boolean))]
  if (uniqueIds.length === 0) return

  await Promise.allSettled(uniqueIds.map(async (publicId) => {
    try {
      await deleteUnusedCloudinaryImage(publicId)
    } catch (error) {
      console.error(`Failed to delete Cloudinary image ${publicId}:`, error?.message || error)
    }
  }))
}

function pickProductFields(input = {}) {
  const data = {}
  for (const field of PRODUCT_FIELDS) {
    if (input[field] !== undefined) data[field] = input[field]
  }

  if (data.code !== undefined) {
    const code = data.code == null ? '' : String(data.code).trim().toUpperCase()
    if (code) {
      data.code = code
    } else {
      delete data.code
    }
  }

  if (data.discount !== undefined) {
    const discount = Number(data.discount)
    data.discount = Number.isFinite(discount) ? Math.max(0, Math.round(discount)) : 0
  }

  if (data.images !== undefined) {
    data.images = normalizeProductImages(data.images)
  }

  return data
}

function pickInventoryFields(input = {}) {
  const data = {}
  for (const field of INVENTORY_FIELDS) {
    if (input[field] !== undefined) data[field] = input[field]
  }
  return data
}

function pickUsedDeviceFields(input = {}) {
  const data = {}
  for (const field of USED_DEVICE_FIELDS) {
    if (input[field] !== undefined) data[field] = input[field]
  }
  return data
}

function withGeneratedSlug(data) {
  if (data.slug) return data
  const base = slugify(`${data.name || data.model || 'product'} ${data.code || ''}`)
  return { ...data, slug: base || `product-${Date.now()}` }
}

async function assertUniqueProductCode(code, excludeId) {
  if (!code) return

  const query = { code }
  if (excludeId) query._id = { $ne: excludeId }

  if (await Product.exists(query)) {
    const error = new Error('A product with this code already exists')
    error.statusCode = 409
    throw error
  }
}

async function assertBranchExists(branchId) {
  if (!branchId) {
    const error = new Error('Branch is required')
    error.statusCode = 400
    throw error
  }

  if (!mongoose.isValidObjectId(branchId) || !(await Branch.exists({ _id: branchId }))) {
    const error = new Error('Branch not found')
    error.statusCode = 404
    throw error
  }
}

function uniqueError(message) {
  const error = new Error(message)
  error.statusCode = 409
  return error
}

function normalizePhone(value) {
  return String(value ?? '').replace(/\D/g, '').slice(0, 15)
}

function normalizeLocationText(value) {
  return String(value ?? '').trim().slice(0, 300)
}

function normalizeLocationUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  let url
  try {
    url = new URL(raw)
  } catch {
    const error = new Error('Location link must be a valid URL')
    error.statusCode = 400
    throw error
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    const error = new Error('Location link must start with http:// or https://')
    error.statusCode = 400
    throw error
  }

  return url.toString()
}

function toAdminBranch(branch) {
  if (!branch) return null
  return {
    id: String(branch._id),
    name: branch.name,
    slug: branch.slug,
    whatsappNumber: branch.whatsappNumber || '',
    locationText: branch.locationText || '',
    locationUrl: branch.locationUrl || '',
    active: branch.active,
  }
}

function toAdminBrand(brand) {
  if (!brand) return null
  return {
    id: String(brand._id),
    name: brand.name,
    slug: brand.slug,
    active: brand.active,
  }
}

function toBranch(branch) {
  if (!branch) return null
  return {
    id: String(branch._id),
    name: branch.name,
    slug: branch.slug,
  }
}

function toInventoryItem(item) {
  const product = item.product && typeof item.product === 'object' && item.product.brand
    ? { id: String(item.product._id), brand: item.product.brand, model: item.product.model, name: item.product.name }
    : undefined
  return {
    id: String(item._id),
    product,
    branch: toBranch(item.branch),
    storage: item.storage,
    ram: item.ram || '',
    colour: item.colour || '',
    condition: item.condition || 'New',
    batteryHealth: item.batteryHealth ?? 100,
    cycleCount: item.cycleCount ?? null,
    quantity: item.quantity,
    priceOverridePaise: item.priceOverridePaise ?? null,
    isActive: item.isActive,
    status: item.status || (item.isActive ? 'available' : 'transferring'),
  }
}

function toUsedDevice(item) {
  const product = item.product && typeof item.product === 'object' && item.product.brand
    ? { id: String(item.product._id), brand: item.product.brand, model: item.product.model, name: item.product.name }
    : undefined
  return {
    id: String(item._id),
    product,
    branch: toBranch(item.branch),
    storage: item.storage,
    ram: item.ram || '',
    colour: item.colour || '',
    condition: item.condition,
    batteryHealth: item.batteryHealth ?? null,
    cycleCount: item.cycleCount ?? null,
    pricePaise: item.pricePaise,
    status: item.status,
    images: item.images || [],
  }
}

function toAdminProduct(product, inventory = [], usedDevices = []) {
  return {
    id: String(product._id),
    code: product.code || '',
    brand: product.brand,
    model: product.model,
    name: product.name,
    slug: product.slug,
    basePricePaise: product.basePricePaise,
    discount: product.discount || 0,
    images: normalizeProductImages(product.images),
    description: product.description || '',
    display: product.display || '',
    displayType: product.displayType || '',
    camera: product.camera || '',
    bajajFinanceAvailable: Boolean(product.bajajFinanceAvailable),
    deliveryAvailable: Boolean(product.deliveryAvailable),
    isActive: product.isActive,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    inventory: inventory.map(toInventoryItem),
    usedDevices: usedDevices.map(toUsedDevice),
  }
}

export async function listAdminProducts() {
  return withCache(productsCache, loadAdminProducts, ADMIN_CACHE_TTL_MS)
}

async function loadAdminProducts() {
  const products = await Product.find().sort({ updatedAt: -1, createdAt: -1 }).lean()
  if (products.length === 0) return []

  const productIds = products.map((product) => product._id)
  const [inventory, usedDevices] = await Promise.all([
    Inventory.find({ product: { $in: productIds } })
      .populate({ path: 'branch', select: 'name slug' })
      .sort({ createdAt: -1 })
      .lean(),
    UsedDevice.find({ product: { $in: productIds } })
      .populate({ path: 'branch', select: 'name slug' })
      .sort({ createdAt: -1 })
      .lean(),
  ])

  const inventoryByProduct = new Map()
  const usedByProduct = new Map()

  for (const item of inventory) {
    const key = String(item.product)
    const list = inventoryByProduct.get(key) || []
    list.push(item)
    inventoryByProduct.set(key, list)
  }

  for (const item of usedDevices) {
    const key = String(item.product)
    const list = usedByProduct.get(key) || []
    list.push(item)
    usedByProduct.set(key, list)
  }

  return products.map((product) =>
    toAdminProduct(
      product,
      inventoryByProduct.get(String(product._id)) || [],
      usedByProduct.get(String(product._id)) || []
    )
  )
}

export async function listAdminBranches() {
  return withCache(branchesCache, loadAdminBranches, ADMIN_CACHE_TTL_MS)
}

async function loadAdminBranches() {
  const branches = await Branch.find()
    .sort({ name: 1 })
    .select('name slug whatsappNumber locationText locationUrl active')
    .lean()

  return branches.map(toAdminBranch)
}

export async function createAdminBranch(input = {}) {
  const name = String(input.name ?? '').trim()
  if (!name) {
    const error = new Error('Branch name is required')
    error.statusCode = 400
    throw error
  }

  const slug = slugify(name)
  if (!slug) {
    const error = new Error('Branch name must contain letters or numbers')
    error.statusCode = 400
    throw error
  }

  if (await Branch.exists({ slug })) throw uniqueError('This branch already exists')

  const branch = await Branch.create({
    name,
    slug,
    whatsappNumber: normalizePhone(input.whatsappNumber),
    locationText: normalizeLocationText(input.locationText),
    locationUrl: normalizeLocationUrl(input.locationUrl),
    active: input.active !== false,
  })

  invalidateAdminCache()
  return toAdminBranch(branch.toObject())
}

export async function updateAdminBranch(id, input = {}) {
  if (!mongoose.isValidObjectId(id)) return null

  const branch = await Branch.findById(id)
  if (!branch) return null

  if (input.name !== undefined) {
    const name = String(input.name).trim()
    const slug = slugify(name)

    if (!name) {
      const error = new Error('Branch name is required')
      error.statusCode = 400
      throw error
    }

    if (!slug) {
      const error = new Error('Branch name must contain letters or numbers')
      error.statusCode = 400
      throw error
    }

    if (slug !== branch.slug && (await Branch.exists({ slug, _id: { $ne: id } }))) {
      throw uniqueError('This branch already exists')
    }

    branch.name = name
    branch.slug = slug
  }

  if (input.whatsappNumber !== undefined) {
    branch.whatsappNumber = normalizePhone(input.whatsappNumber)
  }

  if (input.locationText !== undefined) {
    branch.locationText = normalizeLocationText(input.locationText)
  }

  if (input.locationUrl !== undefined) {
    branch.locationUrl = normalizeLocationUrl(input.locationUrl)
  }

  if (input.active !== undefined) branch.active = Boolean(input.active)

  await branch.save()
  invalidateAdminCache()
  return toAdminBranch(branch.toObject())
}

export async function deleteAdminBranch(id) {
  if (!mongoose.isValidObjectId(id)) return false

  const [inventoryCount, usedCount] = await Promise.all([
    Inventory.countDocuments({ branch: id }),
    UsedDevice.countDocuments({ branch: id }),
  ])

  if (inventoryCount + usedCount > 0) {
    throw uniqueError('This branch has listings. Move or delete them first.')
  }

  const branch = await Branch.findByIdAndDelete(id)
  if (branch) invalidateAdminCache()
  return Boolean(branch)
}

export async function listAdminBrands() {
  return withCache(brandsCache, loadAdminBrands, ADMIN_CACHE_TTL_MS)
}

async function loadAdminBrands() {
  const brands = await Brand.find().sort({ name: 1 }).select('name slug active').lean()
  return brands.map(toAdminBrand)
}

export async function createAdminBrand(input = {}) {
  const name = String(input.name ?? '').trim()
  if (!name) {
    const error = new Error('Brand name is required')
    error.statusCode = 400
    throw error
  }

  const slug = slugify(name)
  if (!slug) {
    const error = new Error('Brand name must contain letters or numbers')
    error.statusCode = 400
    throw error
  }

  if (await Brand.exists({ slug })) throw uniqueError('This brand already exists')

  const brand = await Brand.create({
    name,
    slug,
    active: input.active !== false,
  })

  invalidateAdminCache()
  return toAdminBrand(brand.toObject())
}

export async function updateAdminBrand(id, input = {}) {
  if (!mongoose.isValidObjectId(id)) return null

  const brand = await Brand.findById(id)
  if (!brand) return null

  if (input.name !== undefined) {
    const name = String(input.name).trim()
    const slug = slugify(name)

    if (!name) {
      const error = new Error('Brand name is required')
      error.statusCode = 400
      throw error
    }

    if (!slug) {
      const error = new Error('Brand name must contain letters or numbers')
      error.statusCode = 400
      throw error
    }

    if (slug !== brand.slug && (await Brand.exists({ slug, _id: { $ne: id } }))) {
      throw uniqueError('This brand already exists')
    }

    const previousName = brand.name
    brand.name = name
    brand.slug = slug

    if (previousName !== name) {
      await Product.updateMany({ brand: previousName }, { brand: name })
    }
  }

  if (input.active !== undefined) brand.active = Boolean(input.active)

  await brand.save()
  invalidateAdminCache()
  return toAdminBrand(brand.toObject())
}

export async function deleteAdminBrand(id) {
  if (!mongoose.isValidObjectId(id)) return false

  const brand = await Brand.findById(id)
  if (!brand) return false

  if (await Product.exists({ brand: brand.name })) {
    throw uniqueError('This brand is used by products. Reassign them first.')
  }

  await Brand.deleteOne({ _id: id })
  invalidateAdminCache()
  return true
}

export async function warmAdminCache() {
  await Promise.allSettled([listAdminProducts(), listAdminBranches(), listAdminBrands()])
}

export async function createInventoryItem(productId, input) {
  if (!mongoose.isValidObjectId(productId)) return null

  const productExists = await Product.exists({ _id: productId })
  if (!productExists) return null

  const data = pickInventoryFields(input)
  await assertBranchExists(data.branch)
  const inventoryItem = await Inventory.create({ ...data, product: productId })
  await inventoryItem.populate([
    { path: 'branch', select: 'name slug' },
    { path: 'product', select: 'brand model name' },
  ])

  invalidateAdminCache()
  return toInventoryItem(inventoryItem)
}

export async function updateInventoryItem(id, input) {
  if (!mongoose.isValidObjectId(id)) return null

  if (input?.branch !== undefined) await assertBranchExists(input.branch)

  const inventoryItem = await Inventory.findByIdAndUpdate(id, pickInventoryFields(input), {
    returnDocument: 'after',
    runValidators: true,
  })
    .populate({ path: 'branch', select: 'name slug' })
    .populate({ path: 'product', select: 'brand model name' })
    .lean()

  if (!inventoryItem) return null

  invalidateAdminCache()
  return toInventoryItem(inventoryItem)
}

async function deleteProductIfOrphaned(productId) {
  const id = productId?._id || productId
  if (!mongoose.isValidObjectId(id)) return false

  const [hasInventory, hasUsedDevice] = await Promise.all([
    Inventory.exists({ product: id }),
    UsedDevice.exists({ product: id }),
  ])
  if (hasInventory || hasUsedDevice) return false

  const product = await Product.findById(id)
  if (!product) return false

  const publicIds = collectImagePublicIds(product.images)

  await product.deleteOne()
  await HomeFeatured.updateOne({ key: 'home' }, { $pull: { products: product._id } })
  await deleteUnusedCloudinaryImages(publicIds)
  invalidateAdminCache()
  return true
}

export async function deleteInventoryItem(id) {
  if (!mongoose.isValidObjectId(id)) return null

  const inventoryItem = await Inventory.findByIdAndDelete(id)
    .populate('branch', 'name')
    .populate({ path: 'product', select: 'brand model name' })
    .lean()
  if (inventoryItem) {
    await deleteProductIfOrphaned(inventoryItem.product).catch((error) => {
      console.error('Failed to clean up orphaned product after inventory delete:', error?.message || error)
    })
    invalidateAdminCache()
  }
  return inventoryItem ? toInventoryItem(inventoryItem) : null
}

export async function createUsedDevice(productId, input) {
  if (!mongoose.isValidObjectId(productId)) return null

  const productExists = await Product.exists({ _id: productId })
  if (!productExists) return null

  const data = pickUsedDeviceFields(input)
  await assertBranchExists(data.branch)
  const usedDevice = await UsedDevice.create({ ...data, product: productId })
  await usedDevice.populate([
    { path: 'branch', select: 'name slug' },
    { path: 'product', select: 'brand model name' },
  ])

  invalidateAdminCache()
  return toUsedDevice(usedDevice)
}

export async function updateUsedDevice(id, input) {
  if (!mongoose.isValidObjectId(id)) return null

  if (input?.branch !== undefined) await assertBranchExists(input.branch)

  const usedDevice = await UsedDevice.findByIdAndUpdate(id, pickUsedDeviceFields(input), {
    returnDocument: 'after',
    runValidators: true,
  })
    .populate({ path: 'branch', select: 'name slug' })
    .populate({ path: 'product', select: 'brand model name' })
    .lean()

  if (!usedDevice) return null

  invalidateAdminCache()
  return toUsedDevice(usedDevice)
}

export async function deleteUsedDevice(id) {
  if (!mongoose.isValidObjectId(id)) return null

  const usedDevice = await UsedDevice.findByIdAndDelete(id)
    .populate('branch', 'name')
    .populate({ path: 'product', populate: { path: 'brand', select: 'name' } })
    .lean()
  if (usedDevice) {
    await deleteProductIfOrphaned(usedDevice.product).catch((error) => {
      console.error('Failed to clean up orphaned product after used-device delete:', error?.message || error)
    })
    await deleteUnusedCloudinaryImages(collectImagePublicIds(usedDevice.images))
    invalidateAdminCache()
  }
  return usedDevice ? toUsedDevice(usedDevice) : null
}

export async function createAdminProduct(input) {
  const data = withGeneratedSlug(pickProductFields(input))
  await assertUniqueProductCode(data.code)

  const product = await Product.create(data)

  invalidateAdminCache()
  return toAdminProduct(product.toObject())
}

export async function updateAdminProduct(id, input) {
  if (!mongoose.isValidObjectId(id)) return null

  const data = pickProductFields(input)
  if (data.slug === '') Object.assign(data, withGeneratedSlug({ ...data, slug: '' }))
  await assertUniqueProductCode(data.code, id)
  const product = await Product.findByIdAndUpdate(id, data, {
    returnDocument: 'after',
    runValidators: true,
  }).lean()

  if (!product) return null

  invalidateAdminCache()

  const [inventory, usedDevices] = await Promise.all([
    Inventory.find({ product: product._id })
      .populate({ path: 'branch', select: 'name slug' })
      .sort({ createdAt: -1 })
      .lean(),
    UsedDevice.find({ product: product._id })
      .populate({ path: 'branch', select: 'name slug' })
      .sort({ createdAt: -1 })
      .lean(),
  ])

  return toAdminProduct(product, inventory, usedDevices)
}

export async function deleteAdminProductImage(id, input = {}) {
  if (!mongoose.isValidObjectId(id)) return null

  const product = await Product.findById(id)
  if (!product) return null

  const publicId = String(input.publicId ?? '').trim()
  const url = String(input.url ?? '').trim()
  const index = (product.images || []).findIndex((image) => {
    const asset = toImageAsset(image)
    if (!asset) return false
    if (publicId && asset.publicId === publicId) return true
    return asset.url === url
  })

  if (index === -1) {
    const error = new Error('Image not found on this product')
    error.statusCode = 404
    throw error
  }

  const [removed] = product.images.splice(index, 1)
  await product.save()

  await deleteUnusedCloudinaryImages([removed?.publicId])

  invalidateAdminCache()
  return normalizeProductImages(product.images)
}

export async function deleteAdminProduct(id) {
  if (!mongoose.isValidObjectId(id)) return false

  const product = await Product.findById(id)
  if (!product) return false

  const usedDevices = await UsedDevice.find({ product: product._id }).select('images').lean()
  const publicIds = [
    ...collectImagePublicIds(product.images),
    ...usedDevices.flatMap((usedDevice) => collectImagePublicIds(usedDevice.images)),
  ]

  await product.deleteOne()

  await Promise.all([
    Inventory.deleteMany({ product: product._id }),
    UsedDevice.deleteMany({ product: product._id }),
    HomeFeatured.updateOne({ key: 'home' }, { $pull: { products: product._id } }),
  ])

  await deleteUnusedCloudinaryImages(publicIds)

  invalidateAdminCache()
  return true
}
