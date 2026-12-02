import { Router } from 'express'
import {
  createAdminBranch,
  createAdminBrand,
  createAdminProduct,
  createInventoryItem,
  createUsedDevice,
  deleteAdminBranch,
  deleteAdminBrand,
  deleteAdminProduct,
  deleteInventoryItem,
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

export const adminRouter = Router()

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
    res.status(201).json({ product })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create product')
  }
})

adminRouter.put('/products/:id', async (req, res) => {
  try {
    const product = await updateAdminProduct(req.params.id, req.body)
    if (!product) return res.status(404).json({ error: 'Product not found' })
    return res.json({ product })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update product')
  }
})

adminRouter.delete('/products/:id', async (req, res) => {
  try {
    const deleted = await deleteAdminProduct(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Product not found' })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete product')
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

adminRouter.post('/branches', async (req, res) => {
  try {
    const branch = await createAdminBranch(req.body)
    res.status(201).json({ branch })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create branch')
  }
})

adminRouter.put('/branches/:id', async (req, res) => {
  try {
    const branch = await updateAdminBranch(req.params.id, req.body)
    if (!branch) return res.status(404).json({ error: 'Branch not found' })
    return res.json({ branch })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update branch')
  }
})

adminRouter.delete('/branches/:id', async (req, res) => {
  try {
    const deleted = await deleteAdminBranch(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Branch not found' })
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

adminRouter.post('/brands', async (req, res) => {
  try {
    const brand = await createAdminBrand(req.body)
    res.status(201).json({ brand })
  } catch (error) {
    sendAdminError(res, error, 'Failed to create brand')
  }
})

adminRouter.put('/brands/:id', async (req, res) => {
  try {
    const brand = await updateAdminBrand(req.params.id, req.body)
    if (!brand) return res.status(404).json({ error: 'Brand not found' })
    return res.json({ brand })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update brand')
  }
})

adminRouter.delete('/brands/:id', async (req, res) => {
  try {
    const deleted = await deleteAdminBrand(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Brand not found' })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete brand')
  }
})

adminRouter.post('/products/:productId/inventory', async (req, res) => {
  try {
    const inventoryItem = await createInventoryItem(req.params.productId, req.body)
    if (!inventoryItem) return res.status(404).json({ error: 'Product not found' })
    return res.status(201).json({ inventoryItem })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to create new-phone listing')
  }
})

adminRouter.put('/inventory/:id', async (req, res) => {
  try {
    const inventoryItem = await updateInventoryItem(req.params.id, req.body)
    if (!inventoryItem) return res.status(404).json({ error: 'New-phone listing not found' })
    return res.json({ inventoryItem })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update new-phone listing')
  }
})

adminRouter.delete('/inventory/:id', async (req, res) => {
  try {
    const deleted = await deleteInventoryItem(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'New-phone listing not found' })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete new-phone listing')
  }
})

adminRouter.post('/products/:productId/used-devices', async (req, res) => {
  try {
    const usedDevice = await createUsedDevice(req.params.productId, req.body)
    if (!usedDevice) return res.status(404).json({ error: 'Product not found' })
    return res.status(201).json({ usedDevice })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to create used-phone listing')
  }
})

adminRouter.put('/used-devices/:id', async (req, res) => {
  try {
    const usedDevice = await updateUsedDevice(req.params.id, req.body)
    if (!usedDevice) return res.status(404).json({ error: 'Used-phone listing not found' })
    return res.json({ usedDevice })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to update used-phone listing')
  }
})

adminRouter.delete('/used-devices/:id', async (req, res) => {
  try {
    const deleted = await deleteUsedDevice(req.params.id)
    if (!deleted) return res.status(404).json({ error: 'Used-phone listing not found' })
    return res.json({ ok: true })
  } catch (error) {
    return sendAdminError(res, error, 'Failed to delete used-phone listing')
  }
})
