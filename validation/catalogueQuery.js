import { z } from 'zod'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SORT_OPTIONS,
  brandNameFromSlug,
  roundCurrencyPaise,
} from '../lib/constants.js'

const optionalText = (max) => z.string().trim().max(max).optional().catch(undefined)
const optionalLower = (max) =>
  z.string().trim().toLowerCase().max(max).optional().catch(undefined)
const optionalPositiveInt = z.coerce
  .number()
  .int()
  .min(1)
  .optional()
  .catch(undefined)
const optionalMoney = z.coerce
  .number()
  .int()
  .min(0)
  .optional()
  .catch(undefined)

const schema = z.object({
  brand: optionalLower(20),
  category: z.enum(['android', 'laptop', 'accessories']).optional().catch(undefined),
  condition: z.enum(['new', 'used']).optional().catch(undefined),
  storage: optionalText(16),
  ram: optionalText(16),
  colour: optionalText(32),
  branch: optionalLower(40),
  minPrice: optionalMoney,
  maxPrice: optionalMoney,
  q: optionalText(80),
  sort: z.enum(SORT_OPTIONS).optional().catch(undefined),
  page: optionalPositiveInt,
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .optional()
    .catch(undefined),
})

export function parseCatalogueQuery(raw = {}) {
  const parsed = schema.safeParse(raw)
  const data = parsed.success ? parsed.data : {}

  let minPricePaise = roundCurrencyPaise(data.minPrice)
  let maxPricePaise = roundCurrencyPaise(data.maxPrice)

  if (minPricePaise != null && maxPricePaise != null && minPricePaise > maxPricePaise) {
    const swap = minPricePaise
    minPricePaise = maxPricePaise
    maxPricePaise = swap
  }

  return {
    brand: data.brand ? brandNameFromSlug(data.brand) : null,
    brandSlug: data.brand ?? null,
    category: data.category ?? null,
    condition: data.condition ?? null,
    storage: data.storage ?? null,
    ram: data.ram ?? null,
    colour: data.colour ?? null,
    branch: data.branch ?? null,
    minPricePaise,
    maxPricePaise,
    search: data.q ?? null,
    sort: data.sort ?? 'newest',
    page: data.page ?? 1,
    pageSize: data.pageSize ?? DEFAULT_PAGE_SIZE,
  }
}
