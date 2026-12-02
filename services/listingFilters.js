function buildPriceRange(query) {
  const range = {}
  if (query.minPricePaise != null) range.$gte = query.minPricePaise
  if (query.maxPricePaise != null) range.$lte = query.maxPricePaise
  return Object.keys(range).length ? range : null
}

function buildSearch(searchRegex) {
  if (!searchRegex) return null
  return [
    { 'product.brand': searchRegex },
    { 'product.model': searchRegex },
    { 'product.name': searchRegex },
  ]
}

export function buildNewListingMatch(query, searchRegex) {
  const match = {}
  if (query.brand) match['product.brand'] = query.brand
  if (query.storage) match.storage = query.storage
  if (query.colour) match.colour = query.colour
  if (query.branch) match['branch.slug'] = query.branch

  const price = buildPriceRange(query)
  if (price) match.resolvedPricePaise = price

  const search = buildSearch(searchRegex)
  if (search) match.$or = search

  return match
}

export function buildUsedListingMatch(query, searchRegex) {
  const match = {}
  if (query.brand) match['product.brand'] = query.brand
  if (query.storage) match.storage = query.storage
  if (query.colour) match.colour = query.colour
  if (query.branch) match['branch.slug'] = query.branch

  const price = buildPriceRange(query)
  if (price) match.pricePaise = price

  const search = buildSearch(searchRegex)
  if (search) match.$or = search

  return match
}
