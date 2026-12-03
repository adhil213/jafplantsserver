import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import { connectDB, disconnectDB } from './db.js'
import { Branch } from './models/Branch.js'
import { Product } from './models/Product.js'
import { Inventory } from './models/Inventory.js'
import { UsedDevice } from './models/UsedDevice.js'

const BRANCHES = [
  { name: 'Calicut', slug: 'calicut', whatsappNumber: '8921863569' },
  { name: 'Kunnamangalam', slug: 'kunnamangalam', whatsappNumber: '7025211871' },
  { name: 'Batheri', slug: 'batheri', whatsappNumber: '7025211871' },
]

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const raw = await readFile(new URL('../my-app/db.json', import.meta.url), 'utf8')
const legacy = JSON.parse(raw)

await connectDB()

try {
  console.log('Legacy import is intended for development data migration only.')

  for (const branch of BRANCHES) {
    await Branch.updateOne(
      { slug: branch.slug },
      { $set: { ...branch, active: true } },
      { upsert: true }
    )
  }

  const defaultBranch = await Branch.findOne({ slug: 'calicut' })
  let newCount = 0
  let usedCount = 0

  for (const item of legacy.products ?? []) {
    if (!item.code) continue

    const images = [item.image, ...(item.images ?? [])].filter(Boolean)
    const productImages = images.map((url) => ({ url, publicId: '' }))
    const product = await Product.findOneAndUpdate(
      { code: item.code },
      {
        $set: {
          code: item.code,
          brand: 'Apple',
          model: item.name,
          name: item.name,
          slug: `${slugify(item.name)}-${String(item.code).toLowerCase()}`,
          basePricePaise: Math.round(Number(item.price) * 100),
          images: productImages,
          description: item.description ?? '',
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    )

    const isUsed = !/^brand new$/i.test(String(item.condition ?? '').trim())

    if (isUsed) {
      await UsedDevice.updateOne(
        {
          product: product._id,
          branch: defaultBranch._id,
          storage: item.storage,
          colour: item.color ?? '',
          condition: item.condition,
          pricePaise: Math.round(Number(item.price) * 100),
        },
        {
          $set: {
            batteryHealth: item.batteryHealth ?? null,
            status: 'available',
            images,
          },
        },
        { upsert: true }
      )
      usedCount += 1
    } else {
      await Inventory.updateOne(
        {
          product: product._id,
          branch: defaultBranch._id,
          storage: item.storage,
          colour: item.color ?? '',
        },
        {
          $set: {
            quantity: 1,
            priceOverridePaise: null,
            isActive: true,
          },
        },
        { upsert: true }
      )
      newCount += 1
    }
  }

  console.log(`Imported ${newCount} new listings and ${usedCount} used devices.`)
} catch {
  console.error('Legacy import failed. Check MongoDB connection and credentials.')
  process.exitCode = 1
} finally {
  await disconnectDB()
}
