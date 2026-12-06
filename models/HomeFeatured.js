import mongoose from 'mongoose'

const homeFeaturedSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'home' },
    products: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Product' }],
      default: [],
      validate: {
        validator: (products) => products.length <= 5,
        message: 'Choose up to 5 featured products',
      },
    },
  },
  { timestamps: true }
)

export const HomeFeatured =
  mongoose.models.HomeFeatured || mongoose.model('HomeFeatured', homeFeaturedSchema)
