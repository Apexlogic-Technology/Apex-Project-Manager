import { expect, test } from 'vitest'
import { Hono } from 'hono'

import { appOrigin, authMode, authRoutes, currentUser, isSameOriginRequest, newTotpSecret, requireUser, totpUri, verifyTotpCode } from '../src/worker/auth'
import type { AppContext, Database, Env } from '../src/worker/env'

test('uses password authentication and the configured application origin', () => {
  expect(authMode()).toBe('password')
  expect(appOrigin({ APP_ORIGIN: 'https://app.example.test' } as Env, new Request('https://other.example.test/'))).toBe('https://app.example.test')
})

test('same-origin mutations accept origin and referer only for the configured application', () => {
  expect(isSameOriginRequest(new Request('https://app.example.test/api/x', { method: 'POST', headers: { Origin: 'https://app.example.test' } }), 'https://app.example.test')).toBe(true)
  expect(isSameOriginRequest(new Request('https://app.example.test/api/x', { method: 'POST', headers: { Origin: 'https://foreign.example.test' } }), 'https://app.example.test')).toBe(false)
  expect(isSameOriginRequest(new Request('https://app.example.test/api/x', { method: 'POST', headers: { Referer: 'https://foreign.example.test/page' } }), 'https://app.example.test')).toBe(false)
  expect(isSameOriginRequest(new Request('https://app.example.test/api/x', { method: 'POST', headers: { Referer: 'not a URL' } }), 'https://app.example.test')).toBe(false)
})

test('TOTP validates the RFC SHA-1 test vector and rejects malformed codes', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
  expect(verifyTotpCode(secret, '287082', 59_000)).toBe(true)
  expect(verifyTotpCode(secret, '287083', 59_000)).toBe(false)
  expect(verifyTotpCode(secret, '287082x', 59_000)).toBe(false)
})

test('TOTP enrollment secrets have sufficient entropy and a standards-compatible URI', () => {
  const secret = newTotpSecret()
  expect(secret).toMatch(/^[A-Z2-7]{32}$/)
  expect(totpUri(secret, 'person@example.test')).toContain(`secret=${secret}`)
  expect(totpUri(secret, 'person@example.test')).toContain('issuer=Delivery%20Studio')
})

test('auth routes reject cross-origin mutations before processing credentials', async () => {
  const response = await authRoutes.request(
    '/login',
    { method: 'POST', headers: { Origin: 'https://foreign.example.test' } },
    { APP_ORIGIN: 'https://app.example.test' } as Env,
  )
  expect(response.status).toBe(403)
})

test('malformed session cookies are treated as anonymous', async () => {
  const user = await currentUser(
    { SESSION_SECRET: 'test-secret-with-more-than-32-characters' } as Env,
    new Request('https://app.example.test/', { headers: { Cookie: 'delivery_session=%' } }),
    {} as Database,
  )
  expect(user).toBeNull()
})

test('private routes reject anonymous and foreign-origin requests', async () => {
  const app = new Hono<AppContext>()
  app.use('*', async (c, next) => {
    c.set('db', {} as D1Database)
    await next()
  })
  app.use('*', requireUser)
  app.all('*', (c) => c.json({ ok: true }))

  const anonymous = await app.request('https://app.example.test/private', {}, { APP_ORIGIN: 'https://app.example.test' } as Env)
  expect(anonymous.status).toBe(401)
  expect(anonymous.headers.get('Cache-Control')).toBe('private, no-store')

  const foreign = await app.request(
    'https://app.example.test/private',
    { method: 'POST', headers: { Origin: 'https://foreign.example.test' } },
    { APP_ORIGIN: 'https://app.example.test' } as Env,
  )
  expect(foreign.status).toBe(403)
})
