import 'dotenv/config'
import { connectDB, disconnectDB } from './db.js'
import { Product } from './models/Product.js'

function normalizeImage(image) {
  if (!image) return null
  if (typeof image === 'string') {
    const url = image.trim()
    return url ? { url, publicId: '' } : null
  }

  const url = String(image.url ?? '').trim()
  if (!url) return null

  return {
    url,
    publicId: String(image.publicId ?? '').trim(),
  }
}

await connectDB()

try {
  const products = await Product.find().select('_id images').lean()
  let updated = 0

  for (const product of products) {
    const images = product.images || []
    const needsUpdate = images.some((image) => typeof image === 'string')
    if (!needsUpdate) continue

    await Product.updateOne(
      { _id: product._id },
      { $set: { images: images.map(normalizeImage).filter(Boolean) } }
    )
    updated += 1
  }

  console.log(`Migrated images for ${updated} product${updated === 1 ? '' : 's'}.`)
} catch (error) {
  console.error('Image migration failed:', error.message)
  process.exitCode = 1
} finally {
  await disconnectDB()
}
