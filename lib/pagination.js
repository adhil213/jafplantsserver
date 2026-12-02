import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './constants.js'

export function resolvePagination({ page, pageSize } = {}) {
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1
  const rawSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : DEFAULT_PAGE_SIZE
  const safeSize = Math.min(rawSize, MAX_PAGE_SIZE)
  return { page: safePage, pageSize: safeSize, skip: (safePage - 1) * safeSize }
}
