import mongoose from 'mongoose'
import { HomeFeatured } from '../models/HomeFeatured.js'
import { Product } from '../models/Product.js'
import { getProductDetail } from './catalogue.js'

export const MAX_FEATURED_PRODUCTS = 5

const FEATURED_KEY = 'home'
const STATUS_RANK = { available: 0, reserved: 1, sold: 2 }

function invalidSelection(message) {
  const error = new Error(message)
  error.statusCode = 400
  return error
}

export function normalizeFeaturedProductIds(input) {
  if (!Array.isArray(input)) {
    throw invalidSelection('Featured products must be a list')
  }

  const ids = []
  const seen = new Set()

  for (const value of input) {
    const id = String(value ?? '').trim()
    if (!id) continue
    if (!mongoose.isValidObjectId(id)) {
      throw invalidSelection('One of the selected products is invalid')
    }
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }

  if (ids.length > MAX_FEATURED_PRODUCTS) {
    throw invalidSelection(`Choose up to ${MAX_FEATURED_PRODUCTS} featured products`)
  }

  return ids
}

export function pickFeaturedListing(listings = []) {
  if (!Array.isArray(listings) || listings.length === 0) return null

  return [...listings].sort((left, right) => {
    const statusDifference =
      (STATUS_RANK[left?.status] ?? 3) - (STATUS_RANK[right?.status] ?? 3)
    if (statusDifference !== 0) return statusDifference

    const leftPrice = left?.pricePaise ?? Number.MAX_SAFE_INTEGER
    const rightPrice = right?.pricePaise ?? Number.MAX_SAFE_INTEGER
    return leftPrice - rightPrice
  })[0]
}

export async function getFeaturedProductIds() {
  const doc = await HomeFeatured.findOne({ key: FEATURED_KEY }).select('products').lean()
  return (doc?.products || []).map(String)
}

export async function saveFeaturedProductIds(input) {
  const productIds = normalizeFeaturedProductIds(input)

  if (productIds.length > 0) {
    const existing = await Product.find({ _id: { $in: productIds } }).select('_id').lean()
    if (existing.length !== productIds.length) {
      throw invalidSelection('Some selected products no longer exist')
    }
  }

  const doc = await HomeFeatured.findOneAndUpdate(
    { key: FEATURED_KEY },
    { $set: { products: productIds } },
    {
      upsert: true,
      returnDocument: 'after',
      runValidators: true,
      setDefaultsOnInsert: true,
    }
  ).lean()

  return (doc?.products || []).map(String)
}

export async function getFeaturedProducts() {
  const productIds = await getFeaturedProductIds()
  if (productIds.length === 0) return []

  const details = await Promise.all(productIds.map((id) => getProductDetail(id)))

  return details
    .map((detail) => (detail ? pickFeaturedListing(detail.listings) : null))
    .filter(Boolean)
}
