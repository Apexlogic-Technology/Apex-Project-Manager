import { Hono } from 'hono'

import { appOrigin, privateJson } from '../auth'
import { id, mapAttachment, mapDocument, now } from '../db'
import { DOCUMENT_SELECT } from '../db'
import { draftContextFromRows, draftDocument } from '../drafts'
import { inBackground, notifyAwaitingSignoff } from '../notify'
import { gateDocumentsFor } from '../settings'
import type { AppContext, Database } from '../env'
import { deleteAttachments } from '../storage'
import { DOCUMENT_STATUSES, DOC_KINDS, PROJECT_PHASES, docMeta } from '../../shared/types'

export const documents = new Hono<AppContext>()

const STATUSES = new Set<string>(DOCUMENT_STATUSES.map((s) => s.key))
const PHASES = new Set<string>(PROJECT_PHASES.map((p) => p.key))
const KINDS = new Set<string>(DOC_KINDS.map((d) => d.key))

/** Loads a project and its current records, ready for the document drafter. */
async function draftContext(db: Database, owner: string, projectId: string) {
  const project = await db
    .prepare(
      `SELECT p.*, c.name AS client_name, c.industry AS client_industry, c.primary_contact AS client_contact, c.location AS client_location
       FROM projects p LEFT JOIN clients c ON c.id = p.client_id AND c.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? AND p.id = ?`,
    )
    .bind(owner, projectId)
    .first<Record<string, unknown>>()
  if (!project) return null
  const [sprintRows, itemRows, riskRows] = await db.batch([
    db
      .prepare(`SELECT name, goal, start_date, end_date, status, capacity, completed_points FROM sprints WHERE owner_sub = ? AND project_id = ? ORDER BY start_date`)
      .bind(owner, projectId),
    db.prepare(`SELECT title, type, priority, points, status FROM items WHERE owner_sub = ? AND project_id = ? ORDER BY position LIMIT 200`).bind(owner, projectId),
    db
      .prepare(`SELECT title, kind, likelihood, impact, status, owner, mitigation FROM risks WHERE owner_sub = ? AND project_id = ? ORDER BY likelihood * impact DESC LIMIT 50`)
      .bind(owner, projectId),
  ])
  return draftContextFromRows(
    project,
    sprintRows.results as Record<string, unknown>[],
    itemRows.results as Record<string, unknown>[],
    riskRows.results as Record<string, unknown>[],
  )
}

documents.get('/', async (c) => {
  const owner = c.get('user').sub
  const projectId = c.req.query('projectId')
  const phase = c.req.query('phase')
  const status = c.req.query('status')
  const where = ['d.owner_sub = ?']
  const params: unknown[] = [owner]
  if (projectId) {
    where.push('d.project_id = ?')
    params.push(projectId)
  }
  if (phase && PHASES.has(phase)) {
    where.push('d.phase = ?')
    params.push(phase)
  }
  if (status && STATUSES.has(status)) {
    where.push('d.status = ?')
    params.push(status)
  }
  const rows = await c
    .get('db')
    .prepare(
      `SELECT d.id, d.project_id, d.phase, d.kind, d.title, d.status, d.owner, d.signed_off_at, d.created_at, d.updated_at, '' AS body, p.name AS project_name
       FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
       WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC LIMIT 300`,
    )
    .bind(...params)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapDocument) })
})

documents.get('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const [row, attachments] = await db.batch([
    db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, c.req.param('id')),
    db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND document_id = ? ORDER BY created_at DESC`).bind(owner, c.req.param('id')),
  ])
  const document = row.results[0]
  if (!document) return c.json({ error: 'Not found.' }, 404)
  return privateJson(c, {
    document: mapDocument(document as Record<string, unknown>),
    attachments: (attachments.results as Record<string, unknown>[]).map(mapAttachment),
  })
})

type DocumentInput = {
  projectId?: string
  kind?: string
  title?: string
  owner?: string | null
  body?: string
  status?: string
}

documents.post('/', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const input = await c.req.json<DocumentInput>()
  if (!input.projectId) return c.json({ error: 'Choose a project.' }, 400)
  if (!input.kind || !KINDS.has(input.kind)) return c.json({ error: 'Choose a document type.' }, 400)
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, input.projectId).first<{ id: string }>()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const existing = await db
    .prepare(`SELECT id FROM documents WHERE owner_sub = ? AND project_id = ? AND kind = ?`)
    .bind(owner, input.projectId, input.kind)
    .first<{ id: string }>()
  if (existing) return c.json({ error: 'That document already exists for this project.', documentId: existing.id }, 409)
  const meta = docMeta(input.kind)
  const documentId = id()
  const t = now()
  // Draft from the project's own records so the document opens with real
  // content, not an empty skeleton.
  const draft = await draftContext(db, owner, input.projectId)
  if (!draft) return c.json({ error: 'Project not found.' }, 404)
  const gateKeys = await gateDocumentsFor(db)
  await db
    .prepare(
      `INSERT INTO documents (id, owner_sub, project_id, phase, kind, title, status, owner, body, signed_off_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, NULL, ?, ?)`,
    )
    .bind(
      documentId,
      owner,
      input.projectId,
      meta.phase,
      meta.key,
      input.title?.trim().slice(0, 160) || meta.label,
      input.owner?.trim().slice(0, 80) || null,
      input.body ?? draftDocument(meta.key, { ...draft, gateKeys }),
      t,
      t,
    )
    .run()
  const row = await db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first()
  return privateJson(c, { document: mapDocument(row as Record<string, unknown>) }, 201)
})

// Rebuilds a document from the project's current records. Approved and signed
// documents are locked so a gate record cannot silently change after sign-off.
documents.post('/:id/regenerate', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const documentId = c.req.param('id')
  const existing = await db
    .prepare(`SELECT id, project_id, kind, status FROM documents WHERE owner_sub = ? AND id = ?`)
    .bind(owner, documentId)
    .first<{ id: string; project_id: string; kind: string; status: string }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (existing.status === 'signed' || existing.status === 'approved') {
    return c.json({ error: 'Approved or signed documents are locked. Move this document back to draft first.' }, 409)
  }
  const draft = await draftContext(db, owner, existing.project_id)
  if (!draft) return c.json({ error: 'Project not found.' }, 404)
  const gateKeys = await gateDocumentsFor(db)
  await db
    .prepare(`UPDATE documents SET body = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(draftDocument(existing.kind, { ...draft, gateKeys }), now(), owner, documentId)
    .run()
  const row = await db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first()
  return privateJson(c, { document: mapDocument(row as Record<string, unknown>) })
})

documents.patch('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const documentId = c.req.param('id')
  const input = await c.req.json<DocumentInput>()
  const existing = await db.prepare(`SELECT * FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId).first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  const status = input.status && STATUSES.has(input.status) ? input.status : (existing.status as string)
  const signedOffAt =
    status === 'signed' ? ((existing.signed_off_at as number | null) ?? now()) : status === 'draft' ? null : (existing.signed_off_at as number | null)
  await db
    .prepare(`UPDATE documents SET title = ?, owner = ?, body = ?, status = ?, signed_off_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(
      (input.title ?? (existing.title as string)).trim().slice(0, 160) || (existing.title as string),
      input.owner === undefined ? (existing.owner as string | null) : input.owner?.trim().slice(0, 80) || null,
      input.body === undefined ? (existing.body as string) : input.body.slice(0, 40_000),
      status,
      signedOffAt,
      now(),
      owner,
      documentId,
    )
    .run()
  const row = await db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first()
  // Putting a document into review is the moment the client has something to
  // act on, so that is when their contacts hear about it.
  if (status === 'in_review' && existing.status !== 'in_review') {
    inBackground(c, notifyAwaitingSignoff(c.env, db, owner, documentId, appOrigin(c.env, c.req.raw)))
  }
  return privateJson(c, { document: mapDocument(row as Record<string, unknown>) })
})

documents.delete('/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const documentId = c.req.param('id')
  const keys = await db.prepare(`SELECT key FROM attachments WHERE owner_sub = ? AND document_id = ?`).bind(owner, documentId).all<{ key: string }>()
  await db.batch([
    db.prepare(`DELETE FROM attachments WHERE owner_sub = ? AND document_id = ?`).bind(owner, documentId),
    db.prepare(`DELETE FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId),
  ])
  await deleteAttachments(c.env.ATTACHMENTS_DIR, keys.results.map((row) => row.key))
  return privateJson(c, { ok: true })
})
