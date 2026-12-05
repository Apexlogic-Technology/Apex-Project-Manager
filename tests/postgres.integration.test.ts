import argon2 from 'argon2'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { app } from '../src/worker'
import { ensureSchema, id } from '../src/worker/db'
import type { Env } from '../src/worker/env'
import { PostgresDatabase } from '../src/worker/postgres'

const databaseUrl = process.env.DATABASE_URL

describe.skipIf(!databaseUrl)('PostgreSQL application integration', () => {
  let pool: Pool
  let db: PostgresDatabase
  let env: Env
  let ownerSub: string
  const accountSubs: string[] = []
  const secret = 'integration-test-session-secret-0123456789'

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl })
    db = new PostgresDatabase(pool)
    await ensureSchema(db)
    env = {
      DATABASE_URL: databaseUrl!,
      SESSION_SECRET: secret,
      APP_ORIGIN: 'http://localhost:3001',
      ATTACHMENTS_DIR: '',
      DB: db,
    }
    ownerSub = await createAccount('owner')
  }, 30_000)

  afterAll(async () => {
    if (!pool) return
    for (const sub of accountSubs) {
      await db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(sub).run()
      const account = await db.prepare(`SELECT email FROM accounts WHERE sub = ?`).bind(sub).first<{ email: string }>()
      if (account) {
        await db.prepare(`DELETE FROM login_attempts WHERE email = ?`).bind(account.email).run()
        await db.prepare(`DELETE FROM password_reset_requests WHERE email = ?`).bind(account.email).run()
      }
    }
    if (ownerSub) {
      for (const table of [
        'invoice_lines',
        'payments',
        'invoices',
        'time_entries',
        'items',
        'documents',
        'risks',
        'meetings',
        'sprints',
        'github_issue_links',
        'github_repositories',
        'service_deliverables',
        'service_agreements',
        'attachments',
        'audit',
        'members',
        'clients',
        'projects',
        'workspaces',
      ]) {
        await db.prepare(`DELETE FROM ${table} WHERE owner_sub = ?`).bind(ownerSub).run()
      }
    }
    for (const sub of accountSubs) {
      await db.prepare(`DELETE FROM accounts WHERE sub = ?`).bind(sub).run()
    }
    await pool.end()
  })

  async function createAccount(label: string) {
    const sub = id()
    const email = `${label}-${sub}@example.test`
    const timestamp = Date.now()
    await db
      .prepare(
        `INSERT INTO accounts (sub, email, name, password_hash, password_reset_required, created_at, updated_at)
         VALUES (?, ?, ?, ?, FALSE, ?, ?)`,
      )
      .bind(sub, email, label, await argon2.hash('correct-horse-battery-123'), timestamp, timestamp)
      .run()
    accountSubs.push(sub)
    return sub
  }

  async function signIn(email: string, password: string, ip: string) {
    return app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: env.APP_ORIGIN,
          'X-Real-IP': ip,
        },
        body: JSON.stringify({ email, password }),
      },
      env,
    )
  }

  async function request(path: string, cookie: string, method = 'GET', body?: unknown) {
    return app.request(
      path,
      {
        method,
        headers: {
          Cookie: cookie,
          Origin: env.APP_ORIGIN,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    )
  }

  test('locks out repeated failed logins in PostgreSQL', async () => {
    const sub = await createAccount('lockout')
    const account = await db.prepare(`SELECT email FROM accounts WHERE sub = ?`).bind(sub).first<{ email: string }>()
    const ip = `198.51.100.${Math.ceil(Math.random() * 200)}-${id()}`
    for (let attempt = 0; attempt < 5; attempt++) {
      const response = await signIn(account!.email, 'incorrect-password', ip)
      expect(response.status).toBe(401)
    }
    const locked = await signIn(account!.email, 'correct-horse-battery-123', ip)
    expect(locked.status).toBe(429)
  }, 30_000)

  test('isolates client accounts and completes project, item, and invoice flows', async () => {
    const owner = await db.prepare(`SELECT email FROM accounts WHERE sub = ?`).bind(ownerSub).first<{ email: string }>()
    const ownerLogin = await signIn(owner!.email, 'correct-horse-battery-123', id())
    expect(ownerLogin.status).toBe(200)
    const ownerCookie = ownerLogin.headers.get('set-cookie')!.split(';', 1)[0]

    const clientResponse = await request('/api/clients', ownerCookie, 'POST', { name: 'Integration Client', email: 'billing@example.test' })
    expect(clientResponse.status).toBe(201)
    const { client } = await clientResponse.json() as { client: { id: string } }

    const projectResponse = await request('/api/projects', ownerCookie, 'POST', {
      name: 'Integration Project',
      clientId: client.id,
      commercialModel: 'fixed_fee',
    })
    expect(projectResponse.status).toBe(201)
    const { project } = await projectResponse.json() as { project: { id: string } }

    const itemResponse = await request('/api/items', ownerCookie, 'POST', { projectId: project.id, title: 'Integration task' })
    expect(itemResponse.status).toBe(201)

    const invoiceResponse = await request('/api/billing/invoices', ownerCookie, 'POST', {
      projectId: project.id,
      fixedAmountCents: 50_000,
      taxRateBps: 0,
    })
    expect(invoiceResponse.status).toBe(201)
    const { invoice } = await invoiceResponse.json() as { invoice: { id: string } }
    expect((await request(`/api/billing/invoices/${invoice.id}/issue`, ownerCookie, 'POST')).status).toBe(200)
    expect((await request(`/api/billing/invoices/${invoice.id}/paid`, ownerCookie, 'POST')).status).toBe(200)

    const clientSub = await createAccount('client')
    const clientAccount = await db.prepare(`SELECT email FROM accounts WHERE sub = ?`).bind(clientSub).first<{ email: string }>()
    await db
      .prepare(
        `INSERT INTO members (id, owner_sub, member_sub, email, name, role, client_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'Integration client', 'client', ?, 'active', ?, ?)`,
      )
      .bind(id(), ownerSub, clientSub, clientAccount!.email, client.id, Date.now(), Date.now())
      .run()
    const clientLogin = await signIn(clientAccount!.email, 'correct-horse-battery-123', id())
    expect(clientLogin.status).toBe(200)
    const clientCookie = clientLogin.headers.get('set-cookie')!.split(';', 1)[0]

    expect((await request('/api/items', clientCookie)).status).toBe(403)
    expect((await request('/api/portal', clientCookie)).status).toBe(200)
  }, 60_000)
})
