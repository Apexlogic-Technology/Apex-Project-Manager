import { expect, test } from 'vitest'

import { inBackground, notificationsEnabled } from '../src/worker/notify'

test('notifications stay off until an SMTP host and sender are both configured', () => {
  expect(notificationsEnabled({} as never)).toBe(false)
  expect(notificationsEnabled({ SMTP_HOST: 'smtp.example.test' } as never)).toBe(false)
  expect(notificationsEnabled({ SMTP_FROM: 'studio@example.test' } as never)).toBe(false)
  expect(notificationsEnabled({ SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'studio@example.test' } as never)).toBe(true)
  // Credentials are optional for a relay that needs no auth.
  expect(notificationsEnabled({ SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'studio@example.test', SMTP_USER: 'u' } as never)).toBe(true)
})

test('background notification work never throws at the caller', async () => {
  const pending: Promise<unknown>[] = []
  const context = { executionCtx: { waitUntil: (promise: Promise<unknown>) => pending.push(promise) } } as never
  expect(() => inBackground(context, Promise.reject(new Error('provider down')))).not.toThrow()
  await Promise.all(pending)
  // Callers without an execution context (tests, scripts) are safe too.
  expect(() => inBackground({} as never, Promise.reject(new Error('again')))).not.toThrow()
})
