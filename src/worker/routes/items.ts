import { Hono } from 'hono'

import { privateJson } from '../auth'
import { ITEM_SELECT, id, mapItem, now } from '../db'
import type { AppContext, Database } from '../env'
import { ITEM_STATUSES, ITEM_TYPES, PRIORITIES } from '../../shared/types'
import { itemInputSchema, type ItemInput } from '../../shared/validation'
import { readJson } from '../request-validation'

export const items = new Hono<AppContext>()

const STATUSES = new Set<string>(ITEM_STATUSES.map((s) => s.key))
const TYPES = new Set<string>(ITEM_TYPES.map((t) => t.key))
const PRIORITY_KEYS = new Set<string>(PRIORITIES.map((p) => p.key))

/** Keeps a sprint's completed points in step with its items. */
async function refreshSprint(db: Database, owner: string, sprintId: string | null) {
  if (!sprintId) return
  await db
    .prepare(
      `UPDATE sprints SET completed_points = COALESCE((SELECT SUM(points) FROM items WHERE sprint_id = ? AND owner_sub = ? AND status = 'done'), 0)
       WHERE id = ? AND owner_sub = ?`,
    )
    .bind(sprintId, owner, sprintId, owner)
    .run()
}

items.get('/', async (c) => {
  const owner = c.get('user').sub
  const projectId = c.req.query('projectId')
  const sprintId = c.req.query('sprintId')
  const status = c.req.query('status')
  const where = ['i.owner_sub = ?']
  const params: unknown[] = [owner]
  if (projectId) {
    where.push('i.project_id = ?')
    params.push(projectId)
  }
  if (sprintId) {
    where.push('i.sprint_id = ?')
    params.push(sprintId)
  }
  if (status && STATUSES.has(status)) {
    where.push('i.status = ?')
    params.push(status)
  }
  const rows = await c
    .get('db')
    .prepare(`${ITEM_SELECT} WHERE ${where.join(' AND ')} ORDER BY i.position ASC, i.updated_at DESC LIMIT 500`)
    .bind(...params)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapItem) })
})

items.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const parsed = await readJson(c, itemInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const title = input.title?.trim().slice(0, 200)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  if (!input.projectId) return c.json({ error: 'Choose a project.' }, 400)
  const projectRow = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, input.projectId).first()
  if (!projectRow) return c.json({ error: 'Project not found.' }, 404)
  const itemId = id()
  const t = now()
  const top = await db.prepare(`SELECT MAX(position) AS p FROM items WHERE owner_sub = ? AND project_id = ?`).bind(owner, input.projectId).first<{ p: number | null }>()
  await db
    .prepare(
      `INSERT INTO items (id, owner_sub, project_id, sprint_id, type, title, description, acceptance, priority, points, status, assignee, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      itemId,
      owner,
      input.projectId,
      input.sprintId || null,
      TYPES.has(input.type ?? '') ? input.type : 'story',
      title,
      input.description?.trim().slice(0, 4000) || null,
      input.acceptance?.trim().slice(0, 4000) || null,
      PRIORITY_KEYS.has(input.priority ?? '') ? input.priority : 'should',
      Math.max(0, Math.round(Number(input.points) || 0)),
      STATUSES.has(input.status ?? '') ? input.status : 'backlog',
      input.assignee?.trim().slice(0, 80) || null,
      (top?.p ?? 0) + 1,
      t,
      t,
    )
    .run()
  await refreshSprint(db, owner, input.sprintId || null)
  const row = await db.prepare(`${ITEM_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(owner, itemId).first()
  return privateJson(c, { item: mapItem(row as Record<string, unknown>) }, 201)
})

items.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const itemId = c.req.param('id')
  const parsed = await readJson(c, itemInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT * FROM items WHERE owner_sub = ? AND id = ?`).bind(owner, itemId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const title = (input.title ?? (existing.title as string)).trim().slice(0, 200)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  const pickText = (key: string, camel: keyof ItemInput) =>
    input[camel] === undefined ? (existing[key] as string | null) : (input[camel] as string | null)?.trim() || null
  const sprintId = input.sprintId === undefined ? (existing.sprint_id as string | null) : input.sprintId || null
  await db
    .prepare(
      `UPDATE items SET sprint_id = ?, type = ?, title = ?, description = ?, acceptance = ?, priority = ?, points = ?, status = ?, assignee = ?, position = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      sprintId,
      input.type && TYPES.has(input.type) ? input.type : (existing.type as string),
      title,
      pickText('description', 'description'),
      pickText('acceptance', 'acceptance'),
      input.priority && PRIORITY_KEYS.has(input.priority) ? input.priority : (existing.priority as string),
      input.points === undefined ? Number(existing.points) : Math.max(0, Math.round(Number(input.points) || 0)),
      input.status && STATUSES.has(input.status) ? input.status : (existing.status as string),
      pickText('assignee', 'assignee'),
      input.position === undefined ? Number(existing.position) : Number(input.position),
      now(),
      owner,
      itemId,
    )
    .run()
  await refreshSprint(db, owner, sprintId)
  if (sprintId !== existing.sprint_id) await refreshSprint(db, owner, (existing.sprint_id as string | null) ?? null)
  const row = await db.prepare(`${ITEM_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(owner, itemId).first()
  return privateJson(c, { item: mapItem(row as Record<string, unknown>) })
})

items.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const itemId = c.req.param('id')
  const row = await db.prepare(`SELECT sprint_id FROM items WHERE owner_sub = ? AND id = ?`).bind(owner, itemId).first<{ sprint_id: string | null }>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  const result = await db.prepare(`DELETE FROM items WHERE owner_sub = ? AND id = ?`).bind(owner, itemId).run()
  if (result.meta.changes !== 1) return c.json({ error: 'Not found.' }, 404)
  await refreshSprint(db, owner, row?.sprint_id ?? null)
  return privateJson(c, { ok: true })
})
