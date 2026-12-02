import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeUsedDevice } from '../lib/pricing.js'

test('private device identifiers are stripped from used devices', () => {
  const safe = sanitizeUsedDevice({
    _id: 'abc',
    pricePaise: 50000,
    imei: '356789012345678',
    serialNumber: 'F2LX1234',
    fingerprint: 'fp-internal',
  })

  assert.deepEqual(safe, { _id: 'abc', pricePaise: 50000 })
  assert.equal('imei' in safe, false)
  assert.equal('serialNumber' in safe, false)
  assert.equal('fingerprint' in safe, false)
})
