import { Hono } from 'hono'

import { privateJson } from '../auth'
import {
  MEETING_SELECT,
  PROJECT_SELECT,
  RISK_SELECT,
  SPRINT_SELECT,
  id,
  mapAttachment,
  mapDocument,
  mapMeeting,
  mapProject,
  mapRisk,
  mapSprint,
  now,
} from '../db'
import type { AppContext } from '../env'
import { deleteAttachments } from '../storage'
import { PROJECT_PHASES, PROJECT_STATUSES, COMMERCIAL_MODELS, DOC_KINDS } from '../../shared/types'
import { gateDocumentsFor } from '../settings'

export const projects = new Hono<AppContext>()

const PHASES = new Set<string>(PROJECT_PHASES.map((p) => p.key))
const STATUSES = new Set<string>(PROJECT_STATUSES.map((s) => s.key))
const MODELS = new Set<string>(COMMERCIAL_MODELS.map((m) => m.key))
const HEALTH = new Set(['green', 'amber', 'red'])

const cleanDate = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null)

const PHASE_INDEX = new Map(PROJECT_PHASES.map((phase, index) => [phase.key, index] as const))

// The documents an admin marked as gates for every phase a move forward
// would close. Moving backward or staying put never asks for sign-off.
function gateKindsBetween(from: string, to: string): { key: string; label: string }[] {
  const start = PHASE_INDEX.get(from as never) ?? 0
  const end = PHASE_INDEX.get(to as never) ?? 0
  if (end <= start) return []
  return PROJECT_PHASES.slice(start, end).flatMap((phase) =>
    DOC_KINDS.filter((kind) => kind.phase === phase.key).map((kind) => ({ key: kind.key, label: kind.label })),
  )
}

projects.get('/', async (c) => {
  const owner = c.get('user').sub
  const phase = c.req.query('phase') ?? ''
  const status = c.req.query('status') ?? ''
  const q = (c.req.query('q') ?? '').trim()
  const like = `%${q.replace(/[%_]/g, '')}%`
  const where = ['p.owner_sub = ?']
  const params: unknown[] = [owner]
  if (PHASES.has(phase)) {
    where.push('p.phase = ?')
    params.push(phase)
  }
  if (STATUSES.has(status)) {
    where.push('p.status = ?')
    params.push(status)
  }
  if (q) {
    where.push('(p.name LIKE ? OR p.code LIKE ? OR cl.name LIKE ?)')
    params.push(like, like, like)
  }
  const rows = await c
    .get('db')
    .prepare(`${PROJECT_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 200`)
    .bind(...params)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapProject) })
})

projects.get('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('id')
  const [row, sprints, documents, risks, meetings, attachments] = await db.batch([
    db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.id = ?`).bind(owner, projectId),
    db.prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.project_id = ? ORDER BY s.start_date ASC`).bind(owner, projectId),
    db
      .prepare(
        `SELECT d.id, d.project_id, d.phase, d.kind, d.title, d.status, d.owner, d.signed_off_at, d.created_at, d.updated_at, '' AS body, p.name AS project_name
         FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
         WHERE d.owner_sub = ? AND d.project_id = ? ORDER BY d.phase ASC, d.updated_at DESC`,
      )
      .bind(owner, projectId),
    db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.project_id = ? ORDER BY r.status ASC, (r.likelihood * r.impact) DESC`).bind(owner, projectId),
    db.prepare(`${MEETING_SELECT} WHERE m.owner_sub = ? AND m.project_id = ? ORDER BY m.held_at DESC`).bind(owner, projectId),
    db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND project_id = ? ORDER BY created_at DESC`).bind(owner, projectId),
  ])
  const project = row.results[0]
  if (!project) return c.json({ error: 'Not found.' }, 404)
  return privateJson(c, {
    project: mapProject(project as Record<string, unknown>),
    sprints: (sprints.results as Record<string, unknown>[]).map(mapSprint),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
    meetings: (meetings.results as Record<string, unknown>[]).map(mapMeeting),
    attachments: (attachments.results as Record<string, unknown>[]).map(mapAttachment),
  })
})

type ProjectInput = {
  name?: string
  code?: string
  clientId?: string | null
  phase?: string
  status?: string
  commercialModel?: string
  health?: string
  currency?: string
  budget?: number
  spent?: number
  startDate?: string | null
  targetDate?: string | null
  productOwner?: string | null
  deliveryLead?: string | null
  summary?: string | null
}

projects.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const input = await c.req.json<ProjectInput>()
  const name = input.name?.trim().slice(0, 120)
  if (!name) return c.json({ error: 'Name is required.' }, 400)
  const code = (input.code ?? name.slice(0, 3)).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'PRJ'
  const projectId = id()
  const t = now()
  await db
    .prepare(
      `INSERT INTO projects (id, owner_sub, client_id, name, code, phase, status, commercial_model, health, currency, budget, spent, start_date, target_date, product_owner, delivery_lead, summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      projectId,
      owner,
      input.clientId || null,
      name,
      code,
      PHASES.has(input.phase ?? '') ? input.phase : 'pre_engagement',
      STATUSES.has(input.status ?? '') ? input.status : 'proposal',
      MODELS.has(input.commercialModel ?? '') ? input.commercialModel : 'time_materials',
      HEALTH.has(input.health ?? '') ? input.health : 'green',
      input.currency === 'USD' ? 'USD' : 'GHS',
      Math.max(0, Math.round(Number(input.budget) || 0)),
      Math.max(0, Math.round(Number(input.spent) || 0)),
      cleanDate(input.startDate),
      cleanDate(input.targetDate),
      input.productOwner?.trim().slice(0, 80) || null,
      input.deliveryLead?.trim().slice(0, 80) || null,
      input.summary?.trim().slice(0, 600) || null,
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.id = ?`).bind(owner, projectId).first()
  return privateJson(c, { project: mapProject(row as Record<string, unknown>) }, 201)
})

projects.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('id')
  const input = await c.req.json<ProjectInput>()
  const existing = await db.prepare(`SELECT * FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, projectId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const name = (input.name ?? (existing.name as string)).trim().slice(0, 120)
  if (!name) return c.json({ error: 'Name is required.' }, 400)
  const targetPhase = input.phase && PHASES.has(input.phase) ? input.phase : (existing.phase as string)
  // A phase cannot close while a document an admin made a gate is unsigned.
  const gateKeys = await gateDocumentsFor(db)
  const requiredGates = gateKindsBetween(existing.phase as string, targetPhase).filter((kind) => gateKeys.includes(kind.key))
  if (requiredGates.length) {
    const rows = await db
      .prepare(
        `SELECT kind FROM documents WHERE owner_sub = ? AND project_id = ? AND status = 'signed'
         AND kind IN (${requiredGates.map(() => '?').join(', ')})`,
      )
      .bind(owner, projectId, ...requiredGates.map((kind) => kind.key))
      .all<{ kind: string }>()
    const signed = new Set(rows.results.map((row) => row.kind))
    const missing = requiredGates.filter((kind) => !signed.has(kind.key))
    if (missing.length) {
      return c.json(
        {
          error: `Phase gate: ${missing.map((kind) => kind.label).join(', ')} ${missing.length === 1 ? 'is' : 'are'} still unsigned. Sign off before this phase can close.`,
          missingGates: missing.map((kind) => kind.key),
        },
        409,
      )
    }
  }
  const pickText = (key: string, camel: keyof ProjectInput) =>
    input[camel] === undefined ? (existing[key] as string | null) : (input[camel] as string | null)?.trim() || null
  await db
    .prepare(
      `UPDATE projects SET name = ?, code = ?, client_id = ?, phase = ?, status = ?, commercial_model = ?, health = ?, currency = ?, budget = ?, spent = ?,
         start_date = ?, target_date = ?, product_owner = ?, delivery_lead = ?, summary = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      name,
      input.code !== undefined ? input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || (existing.code as string) : (existing.code as string),
      input.clientId === undefined ? (existing.client_id as string | null) : input.clientId || null,
      targetPhase,
      input.status && STATUSES.has(input.status) ? input.status : (existing.status as string),
      input.commercialModel && MODELS.has(input.commercialModel) ? input.commercialModel : (existing.commercial_model as string),
      input.health && HEALTH.has(input.health) ? input.health : (existing.health as string),
      input.currency === undefined ? ((existing.currency as string) ?? 'GHS') : input.currency === 'USD' ? 'USD' : 'GHS',
      input.budget === undefined ? Number(existing.budget) : Math.max(0, Math.round(Number(input.budget) || 0)),
      input.spent === undefined ? Number(existing.spent) : Math.max(0, Math.round(Number(input.spent) || 0)),
      input.startDate === undefined ? (existing.start_date as string | null) : cleanDate(input.startDate),
      input.targetDate === undefined ? (existing.target_date as string | null) : cleanDate(input.targetDate),
      pickText('product_owner', 'productOwner'),
      pickText('delivery_lead', 'deliveryLead'),
      pickText('summary', 'summary'),
      now(),
      owner,
      projectId,
    )
    .run()
  const row = await db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.id = ?`).bind(owner, projectId).first()
  return privateJson(c, { project: mapProject(row as Record<string, unknown>) })
})

projects.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('id')
  const keys = await db
    .prepare(
      `SELECT key FROM attachments WHERE owner_sub = ? AND project_id = ?
       UNION SELECT a.key FROM attachments a JOIN documents d ON d.id = a.document_id AND d.owner_sub = a.owner_sub
       WHERE a.owner_sub = ? AND d.project_id = ?`,
    )
    .bind(owner, projectId, owner, projectId)
    .all<{ key: string }>()
  await db.batch([
    db.prepare(`DELETE FROM attachments WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM attachments WHERE owner_sub = ? AND document_id IN (SELECT id FROM documents WHERE owner_sub = ? AND project_id = ?)`).bind(owner, owner, projectId),
    db.prepare(`DELETE FROM documents WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM risks WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM meetings WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM items WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM sprints WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
    db.prepare(`DELETE FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, projectId),
  ])
  await deleteAttachments(c.env.ATTACHMENTS_DIR, keys.results.map((row) => row.key))
  return privateJson(c, { ok: true })
})

// Sprints live under a project because they only make sense in that context.
projects.get('/:id/sprints', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.project_id = ? ORDER BY s.start_date ASC`)
    .bind(c.get('user').sub, c.req.param('id'))
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapSprint) })
})
