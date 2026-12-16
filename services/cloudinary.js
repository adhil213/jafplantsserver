import { v2 as cloudinary } from 'cloudinary'

export const MAX_PRODUCT_IMAGES = 5
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

function readConfig() {
  return {
    cloudName: String(process.env.CLOUDINARY_CLOUD_NAME ?? '').trim(),
    apiKey: String(process.env.CLOUDINARY_API_KEY ?? '').trim(),
    apiSecret: String(process.env.CLOUDINARY_API_SECRET ?? '').trim(),
    folder: String(process.env.CLOUDINARY_FOLDER ?? 'jafplanet/products').trim(),
  }
}

export function getCloudinaryFolder() {
  return readConfig().folder
}

export function isCloudinaryConfigured() {
  const config = readConfig()
  return Boolean(config.cloudName && config.apiKey && config.apiSecret)
}

export function getCloudinaryPublicId(imageUrl) {
  const value = String(imageUrl ?? '').trim()
  if (!value) return ''

  try {
    const url = new URL(value)
    const marker = '/upload/'
    const uploadIndex = url.pathname.lastIndexOf(marker)
    if (uploadIndex === -1) return ''

    let parts = url.pathname.slice(uploadIndex + marker.length).split('/').filter(Boolean)
    const versionIndex = parts.findIndex((part) => /^v\d+$/i.test(part))
    if (versionIndex !== -1) parts = parts.slice(versionIndex + 1)

    const folderParts = getCloudinaryFolder().split('/').filter(Boolean)
    const folderIndex = parts.findIndex((part, index) =>
      folderParts.length > 0 && folderParts.every((folderPart, offset) => parts[index + offset] === folderPart)
    )
    if (folderIndex !== -1) parts = parts.slice(folderIndex)

    const publicId = parts.join('/')
    if (!publicId) return ''

    try {
      return decodeURIComponent(publicId).replace(/\.(?:jpe?g|png|webp|gif|avif)$/i, '')
    } catch {
      return publicId.replace(/\.(?:jpe?g|png|webp|gif|avif)$/i, '')
    }
  } catch {
    return value
  }
}

function configureCloudinary() {
  const config = readConfig()

  if (!config.cloudName || !config.apiKey || !config.apiSecret) {
    const error = new Error('Image upload is not configured. Add Cloudinary keys on the server.')
    error.statusCode = 503
    throw error
  }

  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
  })

  return config
}

function uploadBuffer(file, folder) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        unique_filename: true,
        overwrite: false,
      },
      (error, result) => {
        if (error) return reject(error)
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        })
      }
    )

    stream.end(file.buffer)
  })
}

export async function uploadProductImages(files = []) {
  const config = configureCloudinary()
  const results = await Promise.allSettled(
    files.map((file) => uploadBuffer(file, config.folder))
  )
  const images = results
    .filter((result) => result.status === 'fulfilled')
    .map((result) => result.value)
  const failed = results.find((result) => result.status === 'rejected')

  if (failed) {
    await Promise.allSettled(images.map((image) => deleteCloudinaryImage(image.publicId)))
    throw failed.reason
  }

  return images
}

export function isAllowedProductImagePublicId(publicId) {
  const value = String(publicId ?? '').trim()
  const folder = getCloudinaryFolder()
  if (!value || !folder) return false
  return value === folder || value.startsWith(`${folder}/`)
}

export async function deleteCloudinaryImage(publicId) {
  const value = String(publicId ?? '').trim()
  if (!value) return false

  configureCloudinary()
  await cloudinary.uploader.destroy(value, { invalidate: true })
  return true
}
