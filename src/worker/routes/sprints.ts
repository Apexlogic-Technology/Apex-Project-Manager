import { Hono } from 'hono'

import { privateJson } from '../auth'
import { SPRINT_SELECT, id, mapSprint, now } from '../db'
import type { AppContext } from '../env'
import { SPRINT_STATUSES } from '../../shared/types'
import { sprintInputSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

export const sprints = new Hono<AppContext>()

const STATUSES = new Set<string>(SPRINT_STATUSES.map((s) => s.key))
const cleanDate = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null)

sprints.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const parsed = await readJson(c, sprintInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  if (!input.projectId) return c.json({ error: 'Choose a project.' }, 400)
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, input.projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const last = await db
    .prepare(`SELECT name FROM sprints WHERE owner_sub = ? AND project_id = ? ORDER BY start_date DESC LIMIT 1`)
    .bind(owner, input.projectId)
    .first<{ name: string }>()
  const nextNumber = Number(last?.name?.match(/\d+/)?.[0] ?? 0) + 1
  const name = input.name?.trim().slice(0, 60) || `Sprint ${nextNumber}`
  const t = now()
  const sprintId = id()
  await db
    .prepare(
      `INSERT INTO sprints (id, owner_sub, project_id, name, goal, start_date, end_date, status, capacity, completed_points, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(
      sprintId,
      owner,
      input.projectId,
      name,
      input.goal?.trim().slice(0, 400) || null,
      cleanDate(input.startDate),
      cleanDate(input.endDate),
      input.status && STATUSES.has(input.status) ? input.status : 'planned',
      Math.max(0, Math.round(Number(input.capacity) || 0)),
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.id = ?`).bind(owner, sprintId).first()
  return privateJson(c, { sprint: mapSprint(row as Record<string, unknown>) }, 201)
})

sprints.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const sprintId = c.req.param('id')
  const parsed = await readJson(c, sprintInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT * FROM sprints WHERE owner_sub = ? AND id = ?`).bind(owner, sprintId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  await db
    .prepare(
      `UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, status = ?, capacity = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      (input.name ?? (existing.name as string)).trim().slice(0, 60) || (existing.name as string),
      input.goal === undefined ? (existing.goal as string | null) : input.goal?.trim().slice(0, 400) || null,
      input.startDate === undefined ? (existing.start_date as string | null) : cleanDate(input.startDate),
      input.endDate === undefined ? (existing.end_date as string | null) : cleanDate(input.endDate),
      input.status && STATUSES.has(input.status) ? input.status : (existing.status as string),
      input.capacity === undefined ? Number(existing.capacity) : Math.max(0, Math.round(Number(input.capacity) || 0)),
      now(),
      owner,
      sprintId,
    )
    .run()
  const row = await db.prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.id = ?`).bind(owner, sprintId).first()
  return privateJson(c, { sprint: mapSprint(row as Record<string, unknown>) })
})

sprints.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const sprintId = c.req.param('id')
  await db.batch([
    db.prepare(`UPDATE items SET sprint_id = NULL WHERE owner_sub = ? AND sprint_id = ?`).bind(owner, sprintId),
    db.prepare(`DELETE FROM sprints WHERE owner_sub = ? AND id = ?`).bind(owner, sprintId),
  ])
  return privateJson(c, { ok: true })
})
