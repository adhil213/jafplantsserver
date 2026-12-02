export const BRAND_BY_SLUG = {
  apple: 'Apple',
  samsung: 'Samsung',
  oneplus: 'OnePlus',
}

export const BRAND_SLUGS = Object.keys(BRAND_BY_SLUG)

export const CONDITION_FILTERS = {
  new: 'new',
  used: 'used',
}

export const SORT_OPTIONS = ['price_asc', 'price_desc', 'newest', 'name']

export const DEFAULT_PAGE_SIZE = 12
export const MAX_PAGE_SIZE = 48

export function brandNameFromSlug(slug) {
  if (!slug) return null
  return BRAND_BY_SLUG[String(slug).toLowerCase()] || null
}

export function roundCurrencyPaise(rupees) {
  if (rupees == null) return null
  const value = Number(rupees)
  if (!Number.isFinite(value) || value < 0) return null
  return Math.round(value * 100)
}
