import { expect, test } from 'vitest'
import { Hono } from 'hono'

import { rateLimit } from '../src/worker/rate-limit'
import type { AppContext, Database, DatabaseStatement, Env } from '../src/worker/env'

test('rate limits repeated requests and advertises the retry delay', async () => {
  const buckets = new Map<string, { request_count: number; window_started_at: number }>()
  const db = {
    prepare(sql: string) {
      let params: unknown[] = []
      const statement: DatabaseStatement = {
        bind(...values) {
          params = values
          return statement
        },
        async run() {
          if (sql.startsWith('INSERT INTO api_rate_limits')) {
            const key = String(params[0])
            const now = Number(params[1])
            const cutoff = Number(params[2])
            const bucket = buckets.get(key)
            if (!bucket || bucket.window_started_at <= cutoff) {
              buckets.set(key, { request_count: 1, window_started_at: now })
            } else {
              bucket.request_count += 1
            }
          }
          return { success: true, meta: { changes: 1 } }
        },
        async first<T>() {
          const bucket = buckets.get(String(params[0]))
          return (bucket ?? null) as T | null
        },
        async all<T>() {
          return { results: [] as T[] }
        },
      }
      return statement
    },
    async batch() {
      return []
    },
  } satisfies Database
  const app = new Hono<AppContext>()
  app.use(
    '*',
    async (c, next) => {
      c.set('db', db)
      c.set('user', { sub: 'account-1', email: 'person@example.test' })
      await next()
    },
    rateLimit({
      name: 'test',
      limit: 2,
      windowMs: 60_000,
      identity: (c) => c.get('user').sub,
    }),
  )
  app.get('/', (c) => c.json({ ok: true }))
  const env = { APP_ORIGIN: 'https://app.example.test' } as Env

  expect((await app.request('/', {}, env)).status).toBe(200)
  expect((await app.request('/', {}, env)).status).toBe(200)
  const limited = await app.request('/', {}, env)
  expect(limited.status).toBe(429)
  expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0)
})
