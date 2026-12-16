import { Router } from 'express'
import multer from 'multer'
import { createRateLimiterFromEnv } from '../lib/rateLimit.js'
import { requireAdmin, requireCsrf, requireSuperAdmin } from '../middleware/adminAuth.js'
import { deleteAdminActivity, listAdminActivity, logAdminActivity } from '../services/adminActivity.js'
import {
  createAdminBranch,
  createAdminBrand,
  createAdminProduct,
  createInventoryItem,
  createUsedDevice,
  deleteAdminBranch,
  deleteAdminBrand,
  deleteAdminProduct,
  deleteAdminProductImage,
  deleteInventoryItem,
  deleteUnusedCloudinaryImage,
  deleteUsedDevice,
  listAdminBranches,
  listAdminBrands,
  listAdminProducts,
  updateAdminBranch,
  updateAdminBrand,
  updateAdminProduct,
  updateInventoryItem,
  updateUsedDevice,
} from '../services/adminProducts.js'
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  isAllowedProductImagePublicId,
  uploadProductImages,
} from '../services/cloudinary.js'
import {
  getFeaturedProductIds,
  saveFeaturedProductIds,
} from '../services/homeFeatured.js'

export const adminRouter = Router()

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: MAX_PRODUCT_IMAGES,
  },
  fileFilter(req, file, callback) {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      return callback(null, true)
    }

    const error = new Error('Only JPG, PNG, or WebP images are allowed')
    error.statusCode = 400
    return callback(error)
  },
})

function acceptProductImages(req, res, next) {
  imageUpload.array('images', MAX_PRODUCT_IMAGES)(req, res, (error) => {
    if (!error) return next()

    if (error.code === 'LIMIT_FILE_SIZE') {
      const sizeError = new Error('Each image must be 5 MB or smaller')
      sizeError.statusCode = 400
      return sendAdminError(res, sizeError, 'Failed to upload images')
    }

    if (error.code === 'LIMIT_FILE_COUNT') {
      const countError = new Error(`You can upload up to ${MAX_PRODUCT_IMAGES} images`)
      countError.statusCode = 400
      return sendAdminError(res, countError, 'Failed to upload images')
    }

    if (!error.statusCode) error.statusCode = 400
    return sendAdminError(res, error, 'Failed to upload images')
  })
}

function sendAdminError(res, error, fallback) {
  if (error?.statusCode) {
    return res.status(error.statusCode).json({ error: error.message })
  }
  if (error?.code === 11000) {
    if (error?.keyPattern?.code) {
      return res.status(409).json({ error: 'A product with this code already exists' })
    }
    return res.status(409).json({ error: 'A record with this value already exists' })
  }
  if (error?.name === 'ValidationError' || error?.name === 'CastError') {
    return res.status(400).json({ error: error.message })
  }
  return res.status(500).json({ error: fallback })
}

const adminMutationLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_ADMIN_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_ADMIN_MAX',
  windowMs: 60_000,
  max: 120,
  keyPrefix: 'admin-mutation',
})

const uploadRateLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_UPLOAD_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_UPLOAD_MAX',
  windowMs: 10 * 60_000,
  max: 20,
  keyPrefix: 'admin-upload',
  message: 'Too many image uploads. Please wait a few minutes and try again.',
})

const imageDeleteRateLimiter = createRateLimiterFromEnv({
  windowEnv: 'RATE_LIMIT_IMAGE_DELETE_WINDOW_MS',
  maxEnv: 'RATE_LIMIT_IMAGE_DELETE_MAX',
  windowMs: 60_000,
  max: 30,
  keyPrefix: 'admin-image-delete',
})

adminRouter.use(requireAdmin)
adminRouter.use(requireCsrf)

adminRouter.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return next()
  }
  return adminMutationLimiter(req, res, next)
})

adminRouter.get('/activity', requireSuperAdmin, async (req, res) => {
  try {
    const items = await listAdminActivity({
      from: req.query.from,
      to: req.query.to,
      limit: req.query.limit,
    })
    res.json({ items })
  } catch (error) {
    sendAdminError(res, error, 'Failed to load activity logs')
  }
})

adminRouter.delete('/activity', requireSuperAdmin, async (req, res) => {
  try {
    const result = await deleteAdminActivity({
      ids: req.body?.ids,
      from: req.body?.from,
      to: req.body?.to,
    })
    await logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'activity-log',
      entityLabel: 'Activity logs',
      details: `Deleted ${result.deletedCount} log(s)`,
    })
    res.json({ ok: true, ...result })
  } catch (error) {
    sendAdminError(res, error, 'Failed to delete activity logs')
  }
})

adminRouter.get('/home-featured', async (req, res) => {
  try {
    const productIds = await getFeaturedProductIds()
    res.json({ productIds })
  } catch (error) {
    sendAdminError(res, error, 'Failed to load home picks')
  }
})

adminRouter.put('/home-featured', async (req, res) => {
  try {
    const productIds = await saveFeaturedProductIds(req.body?.productIds)
    void logAdminActivity(req.adminUser, {
      action: 'update',
      entityType: 'home-featured',
      entityLabel: 'Home picks',
      details: `${productIds.length} product(s) selected`,
    })
    res.json({ productIds })
  } catch (error) {
    sendAdminError(res, error, 'Failed to save home picks')
  }
})

adminRouter.get('/products', async (req, res) => {
  try {
    const items = await listAdminProducts()
    res.json({ items })
  } catch (error) {
    sendAdminError(res, error, 'Failed to load admin products')
  }
})

adminRouter.post('/products', async (req, res) => {
  try {
    const product = await createAdminProduct(req.body)
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'product',
      entityId: product?.id,
      entityLabel: product?.name || product?.model || 'Product',
      details: [product?.brand, product?.model].filter(Boolean).join(' '),
    })
    res.status(201).json({ product })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create product')
  }
})

adminRouter.put('/products/:id', async (req, res) => {
  try {
    const product = await updateAdminProduct(req.params.id, req.body)
    if (!product) return res.status(404).json({ error: 'Product not found' })
    if (req.query.skipLog !== '1') {
      void logAdminActivity(req.adminUser, {
        action: 'update',
        entityType: 'product',
        entityId: product?.id || req.params.id,
        entityLabel: product?.name || product?.model || 'Product',
        details: [product?.brand, product?.model].filter(Boolean).join(' '),
      })
    }
    return res.json({ product })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update product')
  }
})

adminRouter.delete('/products/:id', async (req, res) => {
  try {
    const deleted = await deleteAdminProduct(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Product not found' })
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'product',
      entityId: req.params.id,
      entityLabel: deleted?.name || deleted?.model || 'Product',
      details: [deleted?.brand, deleted?.model].filter(Boolean).join(' '),
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete product')
  }
})

adminRouter.post('/uploads', uploadRateLimiter, acceptProductImages, async (req, res) => {
  try {
    const files = req.files || []
    if (files.length === 0) {
      return res.status(400).json({ error: 'Choose at least one image to upload' })
    }

    const images = await uploadProductImages(files)
    void logAdminActivity(req.adminUser, {
      action: 'upload',
      entityType: 'image',
      entityLabel: 'Product images',
      details: `${images.length} image(s) uploaded`,
    })
    return res.status(201).json({ images })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to upload images')
  }
})

adminRouter.delete('/uploads', imageDeleteRateLimiter, async (req, res) => {
  try {
    const publicId = String(req.body?.publicId ?? '').trim()
    if (!publicId) return res.status(400).json({ error: 'Image public ID is required' })
    if (!isAllowedProductImagePublicId(publicId)) {
      return res.status(400).json({ error: 'Invalid image public ID' })
    }

    const deleted = await deleteUnusedCloudinaryImage(publicId)
    if (!deleted) {
      return res.status(409).json({ error: 'Image is still used by a product. Remove it from the product first.' })
    }
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'image',
      entityLabel: 'Uploaded image',
      entityId: publicId,
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete image')
  }
})

adminRouter.delete('/products/:id/images', imageDeleteRateLimiter, async (req, res) => {
  try {
    const images = await deleteAdminProductImage(req.params.id, req.body)
    if (!images) return res.status(404).json({ error: 'Product not found' })
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'product-image',
      entityId: req.params.id,
      entityLabel: 'Product image',
    })
    return res.json({ images })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete product image')
  }
})

adminRouter.get('/branches', async (req, res) => {
  try {
    const items = await listAdminBranches()
    res.json({ items })
  } catch (error) {
    sendAdminError(res, error, 'Failed to load branches')
  }
})

adminRouter.post('/branches', requireSuperAdmin, async (req, res) => {
  try {
    const branch = await createAdminBranch(req.body)
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'branch',
      entityId: branch?.id,
      entityLabel: branch?.name || 'Branch',
    })
    res.status(201).json({ branch })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create branch')
  }
})

adminRouter.put('/branches/:id', requireSuperAdmin, async (req, res) => {
  try {
    const branch = await updateAdminBranch(req.params.id, req.body)
    if (!branch) return res.status(404).json({ error: 'Branch not found' })
    void logAdminActivity(req.adminUser, {
      action: 'update',
      entityType: 'branch',
      entityId: branch?.id || req.params.id,
      entityLabel: branch?.name || 'Branch',
    })
    return res.json({ branch })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update branch')
  }
})

adminRouter.delete('/branches/:id', requireSuperAdmin, async (req, res) => {
  try {
    const deleted = await deleteAdminBranch(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Branch not found' })
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'branch',
      entityId: req.params.id,
      entityLabel: 'Branch',
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete branch')
  }
})

adminRouter.get('/brands', async (req, res) => {
  try {
    const items = await listAdminBrands()
    res.json({ items })
  } catch (error) {
    sendAdminError(res, error, 'Failed to load brands')
  }
})

adminRouter.post('/brands', requireSuperAdmin, async (req, res) => {
  try {
    const brand = await createAdminBrand(req.body)
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'brand',
      entityId: brand?.id,
      entityLabel: brand?.name || 'Brand',
    })
    res.status(201).json({ brand })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create brand')
  }
})

adminRouter.put('/brands/:id', requireSuperAdmin, async (req, res) => {
  try {
    const brand = await updateAdminBrand(req.params.id, req.body)
    if (!brand) return res.status(404).json({ error: 'Brand not found' })
    void logAdminActivity(req.adminUser, {
      action: 'update',
      entityType: 'brand',
      entityId: brand?.id || req.params.id,
      entityLabel: brand?.name || 'Brand',
    })
    return res.json({ brand })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update brand')
  }
})

adminRouter.delete('/brands/:id', requireSuperAdmin, async (req, res) => {
  try {
    const deleted = await deleteAdminBrand(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Brand not found' })
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'brand',
      entityId: req.params.id,
      entityLabel: 'Brand',
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete brand')
  }
})

adminRouter.post('/products/:productId/inventory', async (req, res) => {
  try {
    const inventoryItem = await createInventoryItem(req.params.productId, req.body)
    if (!inventoryItem) return res.status(404).json({ error: 'Product not found' })
    const parts = [
      inventoryItem?.product?.name || [inventoryItem?.product?.brand, inventoryItem?.product?.model].filter(Boolean).join(' '),
      inventoryItem?.storage,
      inventoryItem?.branch?.name,
    ].filter(Boolean)
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'inventory',
      entityId: inventoryItem?.id,
      entityLabel: parts[0] || 'New phone listing',
      details: parts.slice(1).join(' - '),
    })
    return res.status(201).json({ inventoryItem })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to create new-phone listing')
  }
})

adminRouter.put('/inventory/:id', async (req, res) => {
  try {
    const inventoryItem = await updateInventoryItem(req.params.id, req.body)
    if (!inventoryItem) return res.status(404).json({ error: 'New-phone listing not found' })
    const parts = [
      inventoryItem?.product?.name || [inventoryItem?.product?.brand, inventoryItem?.product?.model].filter(Boolean).join(' '),
      inventoryItem?.storage,
      inventoryItem?.branch?.name,
      inventoryItem?.status ? `Status: ${inventoryItem.status}` : '',
    ].filter(Boolean)
    void logAdminActivity(req.adminUser, {
      action: 'update',
      entityType: 'inventory',
      entityId: inventoryItem?.id || req.params.id,
      entityLabel: parts[0] || 'New phone listing',
      details: parts.slice(1).join(' - '),
    })
    return res.json({ inventoryItem })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update new-phone listing')
  }
})

adminRouter.delete('/inventory/:id', async (req, res) => {
  try {
    const deleted = await deleteInventoryItem(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'New-phone listing not found' })
    const parts = [
      deleted?.product?.name || [deleted?.product?.brand, deleted?.product?.model].filter(Boolean).join(' '),
      deleted?.storage,
      deleted?.branch?.name,
    ].filter(Boolean)
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'inventory',
      entityId: deleted?.id || req.params.id,
      entityLabel: parts[0] || 'New phone listing',
      details: parts.slice(1).join(' - '),
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete new-phone listing')
  }
})

adminRouter.post('/products/:productId/used-devices', async (req, res) => {
  try {
    const usedDevice = await createUsedDevice(req.params.productId, req.body)
    if (!usedDevice) return res.status(404).json({ error: 'Product not found' })
    void logAdminActivity(req.adminUser, {
      action: 'create',
      entityType: 'used-device',
      entityId: usedDevice?.id,
      entityLabel: 'Used phone listing',
      details: `Product ${req.params.productId}`,
    })
    return res.status(201).json({ usedDevice })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to create used-phone listing')
  }
})

adminRouter.put('/used-devices/:id', async (req, res) => {
  try {
    const usedDevice = await updateUsedDevice(req.params.id, req.body)
    if (!usedDevice) return res.status(404).json({ error: 'Used-phone listing not found' })
    void logAdminActivity(req.adminUser, {
      action: 'update',
      entityType: 'used-device',
      entityId: usedDevice?.id || req.params.id,
      entityLabel: 'Used phone listing',
      details: usedDevice?.status ? `Status: ${usedDevice.status}` : '',
    })
    return res.json({ usedDevice })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update used-phone listing')
  }
})

adminRouter.delete('/used-devices/:id', async (req, res) => {
  try {
    const deleted = await deleteUsedDevice(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Used-phone listing not found' })
    const parts = [
      deleted?.product?.name || [deleted?.product?.brand, deleted?.product?.model].filter(Boolean).join(' '),
      deleted?.storage,
      deleted?.branch?.name,
    ].filter(Boolean)
    void logAdminActivity(req.adminUser, {
      action: 'delete',
      entityType: 'used-device',
      entityId: deleted?.id || req.params.id,
      entityLabel: parts[0] || 'Used phone listing',
      details: parts.slice(1).join(' - '),
    })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete used-phone listing')
  }
})

