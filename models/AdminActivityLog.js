import mongoose from 'mongoose'

const adminActivityLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
    actorUsername: { type: String, default: '' },
    actorRole: { type: String, default: '' },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, default: '' },
    entityLabel: { type: String, default: '' },
    details: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

adminActivityLogSchema.index({ createdAt: -1 })
adminActivityLogSchema.index({ actorId: 1, createdAt: -1 })
adminActivityLogSchema.index({ entityType: 1, createdAt: -1 })

export const AdminActivityLog =
  mongoose.models.AdminActivityLog || mongoose.model('AdminActivityLog', adminActivityLogSchema)
