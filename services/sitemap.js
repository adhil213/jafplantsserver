import mongoose from 'mongoose'
import { Product } from '../models/Product.js'

const SITE_URL = 'https://jafplanet.com'

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function buildSitemapXml() {
  const staticPaths = ['/', '/products', '/iphone', '/android', '/laptop', '/accessories']
  const products = await Product.find({ isActive: true })
    .select('_id updatedAt')
    .sort({ updatedAt: -1 })
    .lean()

  const urls = [
    ...staticPaths.map((path) => ({
      loc: `${SITE_URL}${path}`,
      changefreq: 'daily',
      priority: path === '/' ? '1.0' : '0.8',
    })),
    ...products
      .filter((product) => mongoose.isValidObjectId(product?._id))
      .map((product) => ({
        loc: `${SITE_URL}/product/${product._id.toString()}`,
        lastmod: product.updatedAt ? new Date(product.updatedAt).toISOString() : undefined,
        changefreq: 'weekly',
        priority: '0.7',
      })),
  ]

  const body = urls
    .map((url) => {
      const lastmod = url.lastmod ? `<lastmod>${escapeXml(url.lastmod)}</lastmod>` : ''
      return `<url><loc>${escapeXml(url.loc)}</loc>${lastmod}<changefreq>${url.changefreq}</changefreq><priority>${url.priority}</priority></url>`
    })
    .join('')

  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`
}