import mongoose from 'mongoose'

const inventorySchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    branch: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true,
    },
    storage: { type: String, required: true, trim: true },
    colour: { type: String, trim: true, default: '' },
    quantity: { type: Number, required: true, min: 0, default: 0 },
    priceOverridePaise: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
)

inventorySchema.index({ isActive: 1, quantity: 1 })
inventorySchema.index({ product: 1, branch: 1, storage: 1, colour: 1 })

export const Inventory =
  mongoose.models.Inventory || mongoose.model('Inventory', inventorySchema)
