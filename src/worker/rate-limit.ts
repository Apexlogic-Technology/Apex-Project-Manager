import { createHash } from 'node:crypto'
import type { MiddlewareHandler } from 'hono'

import type { AppContext } from './env'

export function rateLimit(options: {
  name: string
  limit: number
  windowMs: number
  identity: (c: Parameters<MiddlewareHandler<AppContext>>[0]) => string
}): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const now = Date.now()
    const bucketKey = createHash('sha256').update(`${options.name}\0${options.identity(c)}`).digest('hex')
    const db = c.get('db')

    await db.prepare(`DELETE FROM api_rate_limits WHERE window_started_at < ?`).bind(now - 24 * 60 * 60 * 1000).run()
    await db
      .prepare(
        `INSERT INTO api_rate_limits (bucket_key, window_started_at, request_count)
         VALUES (?, ?, 1)
         ON CONFLICT (bucket_key) DO UPDATE SET
           window_started_at = CASE
             WHEN api_rate_limits.window_started_at <= ? THEN EXCLUDED.window_started_at
             ELSE api_rate_limits.window_started_at
           END,
           request_count = CASE
             WHEN api_rate_limits.window_started_at <= ? THEN 1
             ELSE api_rate_limits.request_count + 1
           END`,
      )
      .bind(bucketKey, now, now - options.windowMs, now - options.windowMs)
      .run()
    const bucket = await db
      .prepare(`SELECT request_count, window_started_at FROM api_rate_limits WHERE bucket_key = ?`)
      .bind(bucketKey)
      .first<{ request_count: number; window_started_at: number }>()

    if (!bucket) throw new Error('Rate-limit counter was not persisted')
    if (Number(bucket.request_count) > options.limit) {
      const retryAfter = Math.max(1, Math.ceil((Number(bucket.window_started_at) + options.windowMs - now) / 1000))
      c.header('Retry-After', String(retryAfter))
      return c.json({ error: 'Too many requests. Try again later.' }, 429)
    }

    await next()
  }
}
