import { expect, test } from 'vitest'
import { Hono } from 'hono'

import { items } from '../src/worker/routes/items'
import type { AppContext, Env } from '../src/worker/env'
import { authEmailSchema, projectInputSchema, serviceInputSchema, sprintInputSchema } from '../src/shared/validation'

test('preserves empty optional dates and generic forgot-password responses', () => {
  expect(projectInputSchema.safeParse({ name: 'Project', startDate: '', targetDate: '' }).success).toBe(true)
  expect(sprintInputSchema.safeParse({ name: 'Sprint', startDate: '', endDate: '' }).success).toBe(true)
  expect(serviceInputSchema.safeParse({ name: 'Service', startDate: '', nextRenewal: '' }).success).toBe(true)
  expect(authEmailSchema.safeParse({ email: 'not-an-email' }).success).toBe(true)
})

test('rejects invalid business fields before querying the database', async () => {
  const app = new Hono<AppContext>()
  app.use('*', async (c, next) => {
    c.set('db', {} as AppContext['Variables']['db'])
    c.set('user', { sub: 'account-1', email: 'person@example.test' })
    await next()
  })
  app.route('/', items)

  const response = await app.request(
    '/',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: 'project-1', title: 'Build thing', type: 'unsupported' }),
    },
    { APP_ORIGIN: 'https://app.example.test' } as Env,
  )

  expect(response.status).toBe(400)
  expect(await response.json()).toMatchObject({
    error: 'Request body failed validation.',
    issues: [expect.objectContaining({ path: 'type' })],
  })
})

test('returns a client error for malformed JSON', async () => {
  const app = new Hono<AppContext>()
  app.use('*', async (c, next) => {
    c.set('db', {} as AppContext['Variables']['db'])
    c.set('user', { sub: 'account-1', email: 'person@example.test' })
    await next()
  })
  app.route('/', items)

  const response = await app.request(
    '/',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    },
    { APP_ORIGIN: 'https://app.example.test' } as Env,
  )

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'Request body must be valid JSON.' })
})

test('deletes only an existing task owned by the current workspace and refreshes its sprint', async () => {
  const statements: Array<{ sql: string; params: unknown[] }> = []
  const db = {
    prepare(sql: string) {
      let params: unknown[] = []
      return {
        bind(...values: unknown[]) {
          params = values
          return this
        },
        async first() {
          return { sprint_id: 'sprint-1' }
        },
        async run() {
          statements.push({ sql, params })
          return { success: true, meta: { changes: 1 } }
        },
        async all() {
          return { results: [] }
        },
      }
    },
    async batch() {
      return []
    },
  } as unknown as AppContext['Variables']['db']
  const app = new Hono<AppContext>()
  app.use('*', async (c, next) => {
    c.set('db', db)
    c.set('user', { sub: 'workspace-owner', email: 'person@example.test' })
    await next()
  })
  app.route('/', items)

  const response = await app.request('/task-1', { method: 'DELETE' }, { APP_ORIGIN: 'https://app.example.test' } as Env)

  expect(response.status).toBe(200)
  expect(statements).toEqual([
    { sql: 'DELETE FROM items WHERE owner_sub = ? AND id = ?', params: ['workspace-owner', 'task-1'] },
    expect.objectContaining({ sql: expect.stringContaining('UPDATE sprints') }),
  ])
})
