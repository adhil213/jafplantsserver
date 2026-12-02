import mongoose from 'mongoose'

export const BRANDS = ['Apple', 'Samsung', 'OnePlus']

const productSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true, index: true },
    brand: { type: String, required: true, enum: BRANDS, index: true },
    model: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, unique: true },
    basePricePaise: { type: Number, required: true, min: 0 },
    images: { type: [String], default: [] },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
)

productSchema.index({ brand: 1, model: 1 })

export const Product = mongoose.models.Product || mongoose.model('Product', productSchema)
