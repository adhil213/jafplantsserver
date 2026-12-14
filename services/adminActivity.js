import mongoose from 'mongoose'
import { AdminActivityLog } from '../models/AdminActivityLog.js'

function actorInfo(actor) {
  const id = actor?._id ?? actor?.id
  return {
    actorId: id ? new mongoose.Types.ObjectId(String(id)) : null,
    actorUsername: String(actor?.username || ''),
    actorRole: String(actor?.role || ''),
  }
}

export async function logAdminActivity(actor, entry = {}) {
  try {
    await AdminActivityLog.create({
      ...actorInfo(actor),
      action: String(entry.action || 'unknown'),
      entityType: String(entry.entityType || 'unknown'),
      entityId: entry.entityId == null ? '' : String(entry.entityId),
      entityLabel: String(entry.entityLabel || ''),
      details: String(entry.details || '').slice(0, 500),
    })
  } catch (error) {
    console.error('Failed to write admin activity log:', error?.message || error)
  }
}

export async function listAdminActivity({ from, to, limit = 200 } = {}) {
  const query = {}
  const createdAt = {}
  if (from) {
    const d = new Date(from)
    if (!Number.isNaN(d.getTime())) createdAt.$gte = d
  }
  if (to) {
    const d = new Date(to)
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999)
      createdAt.$lte = d
    }
  }
  if (Object.keys(createdAt).length) query.createdAt = createdAt

  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200))
  const items = await AdminActivityLog.find(query)
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean()

  return items.map((item) => ({
    id: String(item._id),
    actorUsername: item.actorUsername || '',
    actorRole: item.actorRole || '',
    action: item.action,
    entityType: item.entityType,
    entityId: item.entityId || '',
    entityLabel: item.entityLabel || '',
    details: item.details || '',
    createdAt: item.createdAt,
  }))
}

function parseDateBoundary(value, endOfDay = false) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  if (endOfDay) d.setHours(23, 59, 59, 999)
  return d
}

export async function deleteAdminActivity({ ids, from, to } = {}) {
  if (Array.isArray(ids) && ids.length) {
    const objectIds = ids
      .map((id) => String(id))
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id))
    if (objectIds.length === 0) return { deletedCount: 0 }
    const result = await AdminActivityLog.deleteMany({ _id: { $in: objectIds } })
    return { deletedCount: result.deletedCount || 0 }
  }

  const fromDate = parseDateBoundary(from)
  const toDate = parseDateBoundary(to, true)
  if (!fromDate && !toDate) {
    const error = new Error('Select log IDs or a date range to delete')
    error.statusCode = 400
    throw error
  }

  const createdAt = {}
  if (fromDate) createdAt.$gte = fromDate
  if (toDate) createdAt.$lte = toDate
  const result = await AdminActivityLog.deleteMany({ createdAt })
  return { deletedCount: result.deletedCount || 0 }
}
