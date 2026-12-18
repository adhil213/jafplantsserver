import mongoose from 'mongoose'

export const USED_STATUSES = ['available', 'reserved', 'sold', 'transferring']

const usedDeviceSchema = new mongoose.Schema(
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
    condition: { type: String, default: '', trim: true },
    batteryHealth: { type: Number, min: 0, max: 100, default: null },
    cycleCount: { type: Number, min: 0, default: null },
    pricePaise: { type: Number, required: true, min: 0 },
    status: { type: String, enum: USED_STATUSES, default: 'available', index: true },
    images: { type: [String], default: [] },
    imei: { type: String, select: false },
    serialNumber: { type: String, select: false },
    fingerprint: { type: String, select: false },
  },
  { timestamps: true }
)

usedDeviceSchema.index({ status: 1, branch: 1 })
usedDeviceSchema.index({ product: 1, status: 1 })

export const UsedDevice =
  mongoose.models.UsedDevice || mongoose.model('UsedDevice', usedDeviceSchema)
