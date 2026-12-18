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
    storage: { type: String, default: '', trim: true },
    ram: { type: String, default: '', trim: true },
    colour: { type: String, trim: true, default: '' },
    condition: { type: String, trim: true, default: '' },
    batteryHealth: { type: Number, min: 0, max: 100, default: 100 },
    cycleCount: { type: Number, min: 0, default: null },
    quantity: { type: Number, required: true, min: 0, default: 0 },
    priceOverridePaise: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, default: true, index: true },
    status: {
      type: String,
      enum: ['available', 'reserved', 'sold', 'transferring'],
      default: 'available',
      index: true,
    },
  },
  { timestamps: true }
)

inventorySchema.index({ isActive: 1, quantity: 1 })
inventorySchema.index({ product: 1, branch: 1, storage: 1, ram: 1, colour: 1 })

export const Inventory =
  mongoose.models.Inventory || mongoose.model('Inventory', inventorySchema)
