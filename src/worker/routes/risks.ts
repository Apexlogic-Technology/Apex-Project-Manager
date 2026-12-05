import { Hono } from 'hono'

import { privateJson } from '../auth'
import { RISK_SELECT, id, mapRisk, now } from '../db'
import type { AppContext } from '../env'
import { riskInputSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

export const risks = new Hono<AppContext>()

const STATUSES = new Set(['open', 'mitigating', 'closed'])
const KINDS = new Set(['risk', 'issue'])
const score = (value: unknown) => Math.min(5, Math.max(1, Math.round(Number(value) || 3)))

risks.get('/', async (c) => {
  const owner = c.get('user').sub
  const projectId = c.req.query('projectId')
  const status = c.req.query('status')
  const where = ['r.owner_sub = ?']
  const params: unknown[] = [owner]
  if (projectId) {
    where.push('r.project_id = ?')
    params.push(projectId)
  }
  if (status && STATUSES.has(status)) {
    where.push('r.status = ?')
    params.push(status)
  }
  const rows = await c
    .get('db')
    .prepare(`${RISK_SELECT} WHERE ${where.join(' AND ')} ORDER BY r.status = 'closed', (r.likelihood * r.impact) DESC, r.updated_at DESC LIMIT 300`)
    .bind(...params)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapRisk) })
})

risks.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const parsed = await readJson(c, riskInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const title = input.title?.trim().slice(0, 200)
  if (!title) return c.json({ error: 'Title is required.' }, 400)
  if (!input.projectId) return c.json({ error: 'Choose a project.' }, 400)
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, input.projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const riskId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO risks (id, owner_sub, project_id, title, kind, likelihood, impact, status, owner, mitigation, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      riskId,
      owner,
      input.projectId,
      title,
      KINDS.has(input.kind ?? '') ? input.kind : 'risk',
      score(input.likelihood),
      score(input.impact),
      STATUSES.has(input.status ?? '') ? input.status : 'open',
      input.owner?.trim().slice(0, 80) || null,
      input.mitigation?.trim().slice(0, 2000) || null,
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.id = ?`).bind(owner, riskId).first()
  return privateJson(c, { risk: mapRisk(row as Record<string, unknown>) }, 201)
})

risks.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const riskId = c.req.param('id')
  const parsed = await readJson(c, riskInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT * FROM risks WHERE owner_sub = ? AND id = ?`).bind(owner, riskId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  await db
    .prepare(
      `UPDATE risks SET title = ?, kind = ?, likelihood = ?, impact = ?, status = ?, owner = ?, mitigation = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      (input.title ?? (existing.title as string)).trim().slice(0, 200) || (existing.title as string),
      input.kind && KINDS.has(input.kind) ? input.kind : (existing.kind as string),
      input.likelihood === undefined ? Number(existing.likelihood) : score(input.likelihood),
      input.impact === undefined ? Number(existing.impact) : score(input.impact),
      input.status && STATUSES.has(input.status) ? input.status : (existing.status as string),
      input.owner === undefined ? (existing.owner as string | null) : input.owner?.trim().slice(0, 80) || null,
      input.mitigation === undefined ? (existing.mitigation as string | null) : input.mitigation?.trim().slice(0, 2000) || null,
      now(),
      owner,
      riskId,
    )
    .run()
  const row = await db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.id = ?`).bind(owner, riskId).first()
  return privateJson(c, { risk: mapRisk(row as Record<string, unknown>) })
})

risks.delete('/:id', async (c) => {
  await c.get('db').prepare(`DELETE FROM risks WHERE owner_sub = ? AND id = ?`).bind(c.get('user').sub, c.req.param('id')).run()
  return privateJson(c, { ok: true })
})
