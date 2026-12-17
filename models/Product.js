import mongoose from 'mongoose'

const productImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, default: '', trim: true },
  },
  { _id: false }
)

const productSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    category: { type: String, enum: ['phone', 'laptop', 'accessories'], default: 'phone', index: true },
    brand: { type: String, required: true, trim: true, index: true },
    model: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, unique: true },
    basePricePaise: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    images: { type: [productImageSchema], default: [] },
    description: { type: String, default: '' },
    display: { type: String, trim: true, default: '' },
    displayType: { type: String, trim: true, default: '' },
    camera: { type: String, trim: true, default: '' },
    bajajFinanceAvailable: { type: Boolean, default: false },
    deliveryAvailable: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
)

productSchema.index({ brand: 1, model: 1 })
productSchema.index(
  { code: 1 },
  { unique: true, sparse: true, name: 'unique_product_code' }
)

export const Product = mongoose.models.Product || mongoose.model('Product', productSchema)
