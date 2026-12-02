import mongoose from 'mongoose'

const brandSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
)

export const Brand = mongoose.models.Brand || mongoose.model('Brand', brandSchema)
