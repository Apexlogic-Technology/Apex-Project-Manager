import { Hono } from 'hono'

import { privateJson } from '../auth'
import { MEETING_SELECT, id, mapMeeting, now } from '../db'
import type { AppContext } from '../env'
import { MEETING_KINDS } from '../../shared/types'
import { meetingInputSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

export const meetings = new Hono<AppContext>()

const KINDS = new Set<string>(MEETING_KINDS.map((k) => k.key))

meetings.get('/', async (c) => {
  const owner = c.get('user').sub
  const projectId = c.req.query('projectId')
  const rows = await c
    .get('db')
    .prepare(`${MEETING_SELECT} WHERE m.owner_sub = ? ${projectId ? 'AND m.project_id = ?' : ''} ORDER BY m.held_at DESC LIMIT 200`)
    .bind(...(projectId ? [owner, projectId] : [owner]))
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapMeeting) })
})

meetings.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const parsed = await readJson(c, meetingInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const title = input.title?.trim().slice(0, 160)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  if (!input.projectId) return c.json({ error: 'Choose a project.' }, 400)
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, input.projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const meetingId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO meetings (id, owner_sub, project_id, kind, title, held_at, attendees, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      meetingId,
      owner,
      input.projectId,
      KINDS.has(input.kind ?? '') ? input.kind : 'status',
      title,
      Number(input.heldAt) || t,
      input.attendees?.trim().slice(0, 400) || null,
      input.notes?.trim().slice(0, 4000) || null,
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${MEETING_SELECT} WHERE m.owner_sub = ? AND m.id = ?`).bind(owner, meetingId).first()
  return privateJson(c, { meeting: mapMeeting(row as Record<string, unknown>) }, 201)
})

meetings.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const meetingId = c.req.param('id')
  const parsed = await readJson(c, meetingInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT * FROM meetings WHERE owner_sub = ? AND id = ?`).bind(owner, meetingId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  await db
    .prepare(`UPDATE meetings SET kind = ?, title = ?, held_at = ?, attendees = ?, notes = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      input.kind && KINDS.has(input.kind) ? input.kind : (existing.kind as string),
      (input.title ?? (existing.title as string)).trim().slice(0, 160) || (existing.title as string),
      input.heldAt === undefined ? Number(existing.held_at) : Number(input.heldAt) || Number(existing.held_at),
      input.attendees === undefined ? (existing.attendees as string | null) : input.attendees?.trim().slice(0, 400) || null,
      input.notes === undefined ? (existing.notes as string | null) : input.notes?.trim().slice(0, 4000) || null,
      now(),
      owner,
      meetingId,
    )
    .run()
  const row = await db.prepare(`${MEETING_SELECT} WHERE m.owner_sub = ? AND m.id = ?`).bind(owner, meetingId).first()
  return privateJson(c, { meeting: mapMeeting(row as Record<string, unknown>) })
})

meetings.delete('/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM meetings WHERE owner_sub = ? AND id = ?`).bind(c.get('user').sub, c.req.param('id')).run()
  return privateJson(c, { ok: true })
})
