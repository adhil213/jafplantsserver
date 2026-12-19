import mongoose from 'mongoose'
import { Product } from '../models/Product.js'

const SITE_URL = 'https://jafplanet.com'
const PUBLIC_PATHS = ['/', '/products', '/iphone', '/android', '/laptop', '/accessories']

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toIsoDate(value) {
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export async function buildSitemapXml() {
  const products = await Product.find({ isActive: true })
    .select('_id updatedAt')
    .sort({ updatedAt: -1 })
    .lean()

  const urls = [
    ...PUBLIC_PATHS.map((pathname) => ({
      loc: `${SITE_URL}${pathname}`,
      changefreq: 'daily',
      priority: pathname === '/' ? '1.0' : '0.8',
    })),
    ...products
      .filter((product) => mongoose.isValidObjectId(product?._id))
      .map((product) => ({
        loc: `${SITE_URL}/product/${product._id.toString()}`,
        lastmod: toIsoDate(product.updatedAt),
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