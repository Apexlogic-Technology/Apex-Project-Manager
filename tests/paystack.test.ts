import { expect, test } from 'vitest'

import { paystackSignature, validPaystackSignature } from '../src/worker/payments'

const SECRET = 'sk_test_example'
const BODY = JSON.stringify({ event: 'charge.success', data: { reference: 'APX-INV-2026-00001-ABC123', amount: 125000, currency: 'GHS' } })

test('a Paystack webhook signature is only accepted for the exact raw body', () => {
  const signature = paystackSignature(BODY, SECRET)
  expect(validPaystackSignature(BODY, signature, SECRET)).toBe(true)
  // Signatures arrive as lowercase hex; case must not matter.
  expect(validPaystackSignature(BODY, signature.toUpperCase(), SECRET)).toBe(true)
  // A different secret, a missing header or a changed body must all fail.
  expect(validPaystackSignature(BODY, signature, 'sk_test_other')).toBe(false)
  expect(validPaystackSignature(BODY, null, SECRET)).toBe(false)
  expect(validPaystackSignature(BODY, '', SECRET)).toBe(false)
  expect(validPaystackSignature(`${BODY} `, signature, SECRET)).toBe(false)
  expect(validPaystackSignature(BODY, 'deadbeef', SECRET)).toBe(false)
})
