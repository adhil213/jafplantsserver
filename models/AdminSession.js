import mongoose from 'mongoose'

const adminSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    csrfToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
)

adminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const AdminSession =
  mongoose.models.AdminSession || mongoose.model('AdminSession', adminSessionSchema)
