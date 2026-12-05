import { Hono } from 'hono'

import { privateJson } from '../auth'
import { DOCUMENT_SELECT, PROJECT_SELECT, hueFor, id, mapClient, mapDocument, mapProject, now } from '../db'
import type { AppContext } from '../env'
import { clientInputSchema, type ClientInput } from '../../shared/validation'
import { readJson } from '../request-validation'

export const clients = new Hono<AppContext>()

const CLIENT_SELECT = `
  SELECT cl.*,
    (SELECT COUNT(*) FROM projects p WHERE p.client_id = cl.id AND p.owner_sub = cl.owner_sub) AS project_count,
    (SELECT COUNT(*) FROM projects p WHERE p.client_id = cl.id AND p.owner_sub = cl.owner_sub AND p.status = 'active') AS active_count,
    (SELECT COALESCE(SUM(budget),0) FROM projects p WHERE p.client_id = cl.id AND p.owner_sub = cl.owner_sub AND p.status <> 'closed') AS contract_value
  FROM clients cl`

clients.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  const owner = c.get('user').sub
  const like = `%${q.replace(/[%_]/g, '')}%`
  const rows = await c
    .get('db')
    .prepare(`${CLIENT_SELECT} WHERE cl.owner_sub = ? ${q ? 'AND (cl.name LIKE ? OR cl.industry LIKE ? OR cl.primary_contact LIKE ?)' : ''} ORDER BY cl.name ASC LIMIT 200`)
    .bind(...(q ? [owner, like, like, like] : [owner]))
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapClient) })
})

clients.get('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const clientId = c.req.param('id')
  const [row, projects, documents] = await db.batch([
    db.prepare(`${CLIENT_SELECT} WHERE cl.owner_sub = ? AND cl.id = ?`).bind(owner, clientId),
    db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.client_id = ? ORDER BY p.updated_at DESC`).bind(owner, clientId),
    db
      .prepare(
        `${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)
         ORDER BY d.updated_at DESC LIMIT 8`,
      )
      .bind(owner, owner, clientId),
  ])
  const client = row.results[0]
  if (!client) return c.json({ error: 'Not found.' }, 404)
  return privateJson(c, {
    client: mapClient(client as Record<string, unknown>),
    projects: (projects.results as Record<string, unknown>[]).map(mapProject),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
  })
})

const STATUSES = new Set(['prospect', 'active', 'past'])

clients.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const parsed = await readJson(c, clientInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const name = input.name?.trim().slice(0, 100)
  if (!name) return c.json({ error: 'Name is required.' }, 400)
  const clientId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO clients (id, owner_sub, name, industry, website, location, primary_contact, email, status, hue, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      clientId,
      owner,
      name,
      input.industry?.trim().slice(0, 60) || null,
      input.website?.trim().toLowerCase().replace(/^https?:\/\//, '').slice(0, 120) || null,
      input.location?.trim().slice(0, 80) || null,
      input.primaryContact?.trim().slice(0, 80) || null,
      input.email?.trim().toLowerCase().slice(0, 120) || null,
      STATUSES.has(input.status ?? '') ? (input.status as string) : 'active',
      hueFor(name),
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${CLIENT_SELECT} WHERE cl.owner_sub = ? AND cl.id = ?`).bind(owner, clientId).first()
  return privateJson(c, { client: mapClient(row as Record<string, unknown>) }, 201)
})

clients.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const clientId = c.req.param('id')
  const parsed = await readJson(c, clientInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT * FROM clients WHERE owner_sub = ? AND id = ?`).bind(owner, clientId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const name = (input.name ?? (existing.name as string)).trim().slice(0, 100)
  if (!name) return c.json({ error: 'Name is required.' }, 400)
  const pick = (key: 'industry' | 'website' | 'location' | 'primary_contact' | 'email', camel: keyof ClientInput) =>
    input[camel] === undefined ? (existing[key] as string | null) : (input[camel] as string | null)?.trim() || null
  await db
    .prepare(
      `UPDATE clients SET name = ?, industry = ?, website = ?, location = ?, primary_contact = ?, email = ?, status = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      name,
      pick('industry', 'industry'),
      pick('website', 'website'),
      pick('location', 'location'),
      pick('primary_contact', 'primaryContact'),
      pick('email', 'email'),
      input.status && STATUSES.has(input.status) ? input.status : (existing.status as string),
      now(),
      owner,
      clientId,
    )
    .run()
  const row = await db.prepare(`${CLIENT_SELECT} WHERE cl.owner_sub = ? AND cl.id = ?`).bind(owner, clientId).first()
  return privateJson(c, { client: mapClient(row as Record<string, unknown>) })
})

clients.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const clientId = c.req.param('id')
  await db.batch([
    db.prepare(`UPDATE projects SET client_id = NULL WHERE owner_sub = ? AND client_id = ?`).bind(owner, clientId),
    db.prepare(`DELETE FROM clients WHERE owner_sub = ? AND id = ?`).bind(owner, clientId),
  ])
  return privateJson(c, { ok: true })
})
