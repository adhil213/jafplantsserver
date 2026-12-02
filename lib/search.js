export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function buildSearchRegex(search) {
  const trimmed = typeof search === 'string' ? search.trim() : ''
  if (!trimmed) return null
  return new RegExp(escapeRegex(trimmed), 'i')
}
