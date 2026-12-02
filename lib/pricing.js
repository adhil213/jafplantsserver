export function resolveNewPricePaise(product, inventory) {
  if (inventory && inventory.priceOverridePaise != null) {
    return inventory.priceOverridePaise
  }
  return product?.basePricePaise ?? null
}

export function isNewListingAvailable(inventory) {
  return Boolean(inventory && inventory.isActive && Number(inventory.quantity) > 0)
}

export function isUsedListingAvailable(device) {
  return Boolean(device && device.status === 'available')
}

const PRIVATE_USED_FIELDS = ['imei', 'serialNumber', 'fingerprint']

export function sanitizeUsedDevice(device) {
  if (!device) return null
  const safe = { ...device }
  for (const field of PRIVATE_USED_FIELDS) {
    delete safe[field]
  }
  return safe
}
