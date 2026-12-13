import mongoose from 'mongoose'

const branchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true },
    whatsappNumber: { type: String, trim: true, default: '' },
    locationText: { type: String, trim: true, default: '', maxlength: 300 },
    locationUrl: { type: String, trim: true, default: '', maxlength: 2048 },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
)

export const Branch = mongoose.models.Branch || mongoose.model('Branch', branchSchema)
