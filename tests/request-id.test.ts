import { expect, test } from 'vitest'

import { app } from '../src/worker'
import type { Env } from '../src/worker/env'

test('adds a unique request ID to API responses', async () => {
  const env = { APP_ORIGIN: 'https://app.example.test' } as Env
  const first = await app.request('/api/health', {}, env)
  const second = await app.request('/api/health', {}, env)
  const firstId = first.headers.get('X-Request-Id')

  expect(firstId).toMatch(/^[0-9a-f-]{36}$/)
  expect(second.headers.get('X-Request-Id')).not.toBe(firstId)
})
