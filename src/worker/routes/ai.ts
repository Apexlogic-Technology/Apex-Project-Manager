import { Hono, type Context } from 'hono'
import { readFile } from 'node:fs/promises'

import {
  AiImportError,
  DEFAULT_GEMINI_MODEL,
  draftProjectDocument,
  extractFollowUps,
  extractProjectImport,
  sanitizeAiImport,
  sanitizeFollowUp,
} from '../ai'
import { privateJson } from '../auth'
import { DOCUMENT_SELECT, id, mapDocument, now } from '../db'
import { draftDocument } from '../drafts'
import type { AppContext, Database, DatabaseStatement } from '../env'
import { loadDraftContext } from '../project-draft'
import { gateDocumentsFor } from '../settings'
import { attachmentPath } from '../storage'
import { DOC_KINDS, docMeta, type AiDecision, type AiImportItem, type AiImportRisk } from '../../shared/types'

export const ai = new Hono<AppContext>()

const MAX_BYTES = 10 * 1024 * 1024
const MIN_PASTED_NOTES = 40
const MAX_PASTED_NOTES = 200_000
const MAX_DOCUMENT_BODY = 40_000
const TEXT_MIME = new Set(['application/json', 'application/xml', 'text/csv', 'text/html', 'text/markdown', 'text/plain'])
const KINDS = new Set(DOC_KINDS.map((kind) => kind.key))

function supportedFile(name: string, mime: string) {
  const lower = name.toLowerCase()
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf' as const
  if (TEXT_MIME.has(mime) || mime.startsWith('text/') || /\.(txt|md|csv|json)$/i.test(lower)) return 'text' as const
  return null
}

function titleKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function aiFailure(c: Context<AppContext>, error: unknown, fallback: string) {
  if (error instanceof AiImportError) {
    // Log the cause too: the browser only shows a short message, and an
    // unlogged 502 is hard to diagnose from the app logs.
    console.error('AI request failed', error.code, error.status, error.message)
    return c.json({ error: error.code, message: error.message }, error.status as 502)
  }
  console.error(error)
  return c.json({ error: fallback }, 500)
}

async function projectFor(db: Database, owner: string, projectId: string) {
  return db.prepare(`SELECT id, name FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, projectId).first<{ id: string; name: string }>()
}

async function loadAttachmentSource(directory: string, db: Database, owner: string, projectId: string, attachmentId: string) {
  const attachment = await db
    .prepare(`SELECT id, key, name, mime, size FROM attachments WHERE owner_sub = ? AND id = ? AND project_id = ?`)
    .bind(owner, attachmentId, projectId)
    .first<{ id: string; key: string; name: string; mime: string; size: number }>()
  if (!attachment) throw new AiImportError('That file is not attached to this project.', 404, 'attachment_not_found')
  if (attachment.size > MAX_BYTES) throw new AiImportError('Files are limited to 10 MB.', 413, 'attachment_too_large')
  const kind = supportedFile(attachment.name, attachment.mime)
  if (!kind) {
    throw new AiImportError(
      'AI accepts PDF or text files. Save Word documents as PDF first, then upload the PDF.',
      400,
      'unsupported_file',
    )
  }
  const path = attachmentPath(directory, attachment.key)
  return {
    id: attachment.id,
    name: attachment.name,
    content: kind === 'pdf' ? new Uint8Array(await readFile(path)) : await readFile(path, 'utf8'),
  }
}

async function loadFollowUpSource(db: Database, owner: string, projectId: string, meetingId: string, documentId: string) {
  if (meetingId) {
    const meeting = await db
      .prepare(`SELECT id, title, kind, held_at, attendees, notes FROM meetings WHERE owner_sub = ? AND project_id = ? AND id = ?`)
      .bind(owner, projectId, meetingId)
      .first<{ id: string; title: string; kind: string; held_at: number; attendees: string | null; notes: string | null }>()
    if (!meeting) throw new AiImportError('Meeting not found.', 404, 'meeting_not_found')
    const notes = (meeting.notes ?? '').trim()
    if (!notes) throw new AiImportError('That meeting has no notes to analyse.', 400, 'empty_source')
    const date = new Date(Number(meeting.held_at)).toISOString().slice(0, 10)
    return {
      id: meeting.id,
      kind: 'meeting',
      label: `Meeting: ${meeting.title} (${date})`,
      text: [
        `MEETING: ${meeting.title}`,
        `TYPE: ${meeting.kind}`,
        `DATE: ${date}`,
        `ATTENDEES: ${meeting.attendees ?? 'Not recorded'}`,
        '',
        'NOTES:',
        notes,
      ].join('\n'),
    }
  }

  if (documentId) {
    const document = await db
      .prepare(`SELECT id, title, kind, body, status FROM documents WHERE owner_sub = ? AND project_id = ? AND id = ?`)
      .bind(owner, projectId, documentId)
      .first<{ id: string; title: string; kind: string; body: string; status: string }>()
    if (!document) throw new AiImportError('Document not found.', 404, 'document_not_found')
    const body = (document.body ?? '').trim()
    if (!body) throw new AiImportError('That document has no content to analyse.', 400, 'empty_source')
    return {
      id: document.id,
      kind: 'document',
      label: `Document: ${document.title} (${docMeta(document.kind).label})`,
      text: [`DOCUMENT: ${document.title}`, `KIND: ${docMeta(document.kind).label}`, '', body].join('\n'),
    }
  }

  throw new AiImportError('Choose a meeting or document to analyse.', 400, 'source_required')
}

async function buildSuggestionStatements(
  db: Database,
  owner: string,
  projectId: string,
  items: AiImportItem[],
  risks: AiImportRisk[],
) {
  const [existingItems, existingRisks, top] = await Promise.all([
    db.prepare(`SELECT title FROM items WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId).all<{ title: string }>(),
    db.prepare(`SELECT title FROM risks WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId).all<{ title: string }>(),
    db.prepare(`SELECT MAX(position) AS position FROM items WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId).first<{ position: number | null }>(),
  ])

  const itemTitles = new Set(existingItems.results.map((row) => titleKey(row.title)))
  const riskTitles = new Set(existingRisks.results.map((row) => titleKey(row.title)))
  const statements: DatabaseStatement[] = []
  const t = now()
  let position = Number(top?.position ?? 0)
  let itemsAdded = 0
  let risksAdded = 0
  let duplicatesSkipped = 0

  for (const item of items) {
    const key = titleKey(item.title)
    if (itemTitles.has(key)) {
      duplicatesSkipped += 1
      continue
    }
    itemTitles.add(key)
    position += 1
    const description = [item.description, `Source: ${item.source}`].filter(Boolean).join('\n\n')
    statements.push(
      db
        .prepare(
          `INSERT INTO items (id, owner_sub, project_id, sprint_id, type, title, description, acceptance, priority, points, status, assignee, position, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'backlog', NULL, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          projectId,
          item.type,
          item.title,
          description.slice(0, 4000),
          item.acceptance || null,
          item.priority,
          item.points,
          position,
          t,
          t,
        ),
    )
    itemsAdded += 1
  }

  for (const risk of risks) {
    const key = titleKey(risk.title)
    if (riskTitles.has(key)) {
      duplicatesSkipped += 1
      continue
    }
    riskTitles.add(key)
    const mitigation = [risk.mitigation, `Source: ${risk.source}`].filter(Boolean).join('\n\n')
    statements.push(
      db
        .prepare(
          `INSERT INTO risks (id, owner_sub, project_id, title, kind, likelihood, impact, status, owner, mitigation, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open', NULL, ?, ?, ?)`,
        )
        .bind(id(), owner, projectId, risk.title, risk.kind, risk.likelihood, risk.impact, mitigation.slice(0, 2000), t, t),
    )
    risksAdded += 1
  }

  return { statements, itemsAdded, risksAdded, duplicatesSkipped, t }
}

function decisionSection(decisions: AiDecision[], sourceLabel: string) {
  return [
    `## Decisions from ${sourceLabel}`,
    '',
    ...decisions.map((decision) => {
      const context = decision.context ? ` ${decision.context}` : ''
      const owner = decision.owner ? ` Owner: ${decision.owner}.` : ''
      return `- **${decision.decision}** —${context}${owner} Source: ${decision.source}`
    }),
  ].join('\n')
}

async function appendDecisions(
  db: Database,
  owner: string,
  projectId: string,
  decisions: AiDecision[],
  sourceLabel: string,
  statements: DatabaseStatement[],
  t: number,
) {
  if (decisions.length === 0) return { added: 0, skipped: 0, issue: null as string | null, documentId: null as string | null }

  const existing = await db
    .prepare(`SELECT id, status, body FROM documents WHERE owner_sub = ? AND project_id = ? AND kind = 'decision_log'`)
    .bind(owner, projectId)
    .first<{ id: string; status: string; body: string }>()

  if (existing && existing.status !== 'draft') {
    return {
      added: 0,
      skipped: decisions.length,
      issue: 'The Decision Log is not a draft. Move it back to draft before appending decisions.',
      documentId: existing.id,
    }
  }

  const section = decisionSection(decisions, sourceLabel)
  if (!existing) {
    const context = await loadDraftContext(db, owner, projectId)
    if (!context) return { added: 0, skipped: decisions.length, issue: 'Project not found.', documentId: null }
    const gateKeys = await gateDocumentsFor(db)
    const meta = docMeta('decision_log')
    const body = `${draftDocument(meta.key, { ...context, gateKeys }).trimEnd()}\n\n${section}`.trim()
    if (body.length > MAX_DOCUMENT_BODY) {
      return { added: 0, skipped: decisions.length, issue: 'The Decision Log would exceed 40,000 characters.', documentId: null }
    }
    const documentId = id()
    statements.push(
      db
        .prepare(
          `INSERT INTO documents (id, owner_sub, project_id, phase, kind, title, status, owner, body, signed_off_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, ?, NULL, ?, ?)`,
        )
        .bind(documentId, owner, projectId, meta.phase, meta.key, meta.label, body, t, t),
    )
    return { added: decisions.length, skipped: 0, issue: null, documentId }
  }

  const body = `${(existing.body ?? '').trimEnd()}\n\n${section}`.trim()
  if (body.length > MAX_DOCUMENT_BODY) {
    return {
      added: 0,
      skipped: decisions.length,
      issue: 'The Decision Log would exceed 40,000 characters. Trim it first.',
      documentId: existing.id,
    }
  }
  statements.push(
    db.prepare(`UPDATE documents SET body = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(body, t, owner, existing.id),
  )
  return { added: decisions.length, skipped: 0, issue: null, documentId: existing.id }
}

// Phase 1: extract board items and risks from a project attachment or from
// notes the user pastes in.
ai.post('/projects/:projectId/extract', async (c) => {
  if (!c.env.GEMINI_API_KEY) {
    return c.json(
      { error: 'ai_not_configured', message: 'AI import is not configured. Add GEMINI_API_KEY to the server environment and restart.' },
      503,
    )
  }
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req
    .json<{ attachmentId?: unknown; text?: unknown }>()
    .catch(() => ({}) as { attachmentId?: unknown; text?: unknown })
  const notes = typeof input.text === 'string' ? input.text.trim() : ''
  const attachmentId = typeof input.attachmentId === 'string' ? input.attachmentId : ''
  if (!notes && !attachmentId) return c.json({ error: 'Paste your notes or choose a document to analyse.' }, 400)
  if (notes && notes.length < MIN_PASTED_NOTES) return c.json({ error: 'Paste at least a few lines of notes.' }, 400)
  if (notes.length > MAX_PASTED_NOTES) {
    return c.json({ error: `Pasted notes are limited to ${MAX_PASTED_NOTES.toLocaleString()} characters.` }, 400)
  }

  try {
    // Pasted notes go straight to Gemini, so attachment storage is only needed
    // for the file path.
    let source: { id: string; name: string; content: Uint8Array | string }
    if (notes) {
      source = { id: 'pasted-notes', name: 'Pasted notes', content: notes }
    } else {
      if (!c.env.ATTACHMENTS_DIR) {
        return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
      }
      const attachment = await loadAttachmentSource(c.env.ATTACHMENTS_DIR, db, owner, projectId, attachmentId)
      source = { id: attachment.id, name: attachment.name, content: attachment.content }
    }
    const result = await extractProjectImport({
      apiKey: c.env.GEMINI_API_KEY,
      model: c.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      fileName: source.name,
      content: source.content,
    })
    return privateJson(c, {
      result,
      source: { attachmentId: source.id, name: source.name },
    })
  } catch (error) {
    return aiFailure(c, error, 'Could not analyse the document.')
  }
})

ai.post('/projects/:projectId/apply', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req.json<{ items?: unknown; risks?: unknown }>().catch(() => ({}) as { items?: unknown; risks?: unknown })
  const cleaned = sanitizeAiImport({ summary: '', items: input.items, risks: input.risks })
  if (cleaned.items.length === 0 && cleaned.risks.length === 0) {
    return c.json({ error: 'Select at least one item or risk to add.' }, 400)
  }

  const built = await buildSuggestionStatements(db, owner, projectId, cleaned.items, cleaned.risks)
  if (built.statements.length > 0) await db.batch(built.statements)
  return privateJson(c, {
    projectId,
    name: `${built.itemsAdded} item${built.itemsAdded === 1 ? '' : 's'}, ${built.risksAdded} risk${built.risksAdded === 1 ? '' : 's'}`,
    itemsAdded: built.itemsAdded,
    risksAdded: built.risksAdded,
    duplicatesSkipped: built.duplicatesSkipped,
  })
})

// Phase 2: complete an existing document template from project data and an
// optional source attachment. The result is a draft the user can edit.
ai.post('/projects/:projectId/document-draft', async (c) => {
  if (!c.env.GEMINI_API_KEY) {
    return c.json(
      { error: 'ai_not_configured', message: 'AI drafting is not configured. Add GEMINI_API_KEY to the server environment and restart.' },
      503,
    )
  }

  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req
    .json<{ kind?: unknown; attachmentId?: unknown }>()
    .catch(() => ({}) as { kind?: unknown; attachmentId?: unknown })
  const kind = typeof input.kind === 'string' ? input.kind : ''
  if (!KINDS.has(kind)) return c.json({ error: 'Choose a document type.' }, 400)

  try {
    const meta = docMeta(kind)
    const existing = await db
      .prepare(`SELECT id, status FROM documents WHERE owner_sub = ? AND project_id = ? AND kind = ?`)
      .bind(owner, projectId, kind)
      .first<{ id: string; status: string }>()
    const context = await loadDraftContext(db, owner, projectId)
    if (!context) return c.json({ error: 'Project not found.' }, 404)
    const gateKeys = await gateDocumentsFor(db)
    const template = draftDocument(kind, { ...context, gateKeys })

    let source: { label: string; fileName: string; content: Uint8Array | string } | undefined
    if (typeof input.attachmentId === 'string' && input.attachmentId) {
      if (!c.env.ATTACHMENTS_DIR) return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
      const attachment = await loadAttachmentSource(c.env.ATTACHMENTS_DIR, db, owner, projectId, input.attachmentId)
      source = { label: `Attachment: ${attachment.name}`, fileName: attachment.name, content: attachment.content }
    }

    const body = await draftProjectDocument({
      apiKey: c.env.GEMINI_API_KEY,
      model: c.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      kind,
      title: meta.label,
      template,
      source,
    })
    return privateJson(c, {
      draft: {
        body,
        kind,
        title: meta.label,
        existing: existing ? { id: existing.id, status: existing.status } : null,
      },
    })
  } catch (error) {
    return aiFailure(c, error, 'Could not prepare the document.')
  }
})

ai.post('/projects/:projectId/document-apply', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req
    .json<{ kind?: unknown; body?: unknown }>()
    .catch(() => ({}) as { kind?: unknown; body?: unknown })
  const kind = typeof input.kind === 'string' ? input.kind : ''
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!KINDS.has(kind)) return c.json({ error: 'Choose a document type.' }, 400)
  if (body.length < 20) return c.json({ error: 'The document is too short to save.' }, 400)
  if (body.length > MAX_DOCUMENT_BODY) return c.json({ error: 'Documents are limited to 40,000 characters.' }, 400)

  const meta = docMeta(kind)
  const existing = await db
    .prepare(`SELECT id, status FROM documents WHERE owner_sub = ? AND project_id = ? AND kind = ?`)
    .bind(owner, projectId, kind)
    .first<{ id: string; status: string }>()
  if (existing && existing.status !== 'draft') {
    return c.json(
      { error: 'Only a draft document can be replaced. Move this document back to draft first.' },
      409,
    )
  }

  const t = now()
  let documentId = existing?.id ?? ''
  if (existing) {
    await db
      .prepare(`UPDATE documents SET body = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
      .bind(body, t, owner, existing.id)
      .run()
  } else {
    documentId = id()
    await db
      .prepare(
        `INSERT INTO documents (id, owner_sub, project_id, phase, kind, title, status, owner, body, signed_off_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, ?, NULL, ?, ?)`,
      )
      .bind(documentId, owner, projectId, meta.phase, meta.key, meta.label, body, t, t)
      .run()
  }

  const row = await db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first()
  return privateJson(c, { document: row ? mapDocument(row as Record<string, unknown>) : null })
})

// Phase 3: meeting notes and status reports become follow-up actions, risks
// and decisions.
ai.post('/projects/:projectId/follow-ups/extract', async (c) => {
  if (!c.env.GEMINI_API_KEY) {
    return c.json(
      { error: 'ai_not_configured', message: 'AI follow-up extraction is not configured. Add GEMINI_API_KEY on the server.' },
      503,
    )
  }

  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req
    .json<{ meetingId?: unknown; documentId?: unknown }>()
    .catch(() => ({}) as { meetingId?: unknown; documentId?: unknown })
  const meetingId = typeof input.meetingId === 'string' ? input.meetingId : ''
  const documentId = typeof input.documentId === 'string' ? input.documentId : ''

  try {
    const source = await loadFollowUpSource(db, owner, projectId, meetingId, documentId)
    const result = await extractFollowUps({
      apiKey: c.env.GEMINI_API_KEY,
      model: c.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
      sourceLabel: source.label,
      sourceText: source.text,
    })
    return privateJson(c, { result, source: { id: source.id, kind: source.kind, label: source.label } })
  } catch (error) {
    return aiFailure(c, error, 'Could not extract follow-ups.')
  }
})

ai.post('/projects/:projectId/follow-ups/apply', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const projectId = c.req.param('projectId')
  const project = await projectFor(db, owner, projectId)
  if (!project) return c.json({ error: 'Project not found.' }, 404)

  const input = await c.req
    .json<{ items?: unknown; risks?: unknown; decisions?: unknown; sourceLabel?: unknown }>()
    .catch(() => ({}) as { items?: unknown; risks?: unknown; decisions?: unknown; sourceLabel?: unknown })
  const cleaned = sanitizeFollowUp({ summary: '', items: input.items, risks: input.risks, decisions: input.decisions })
  if (cleaned.items.length === 0 && cleaned.risks.length === 0 && cleaned.decisions.length === 0) {
    return c.json({ error: 'Select at least one action, risk or decision to add.' }, 400)
  }

  const sourceLabel = typeof input.sourceLabel === 'string' ? input.sourceLabel.trim().slice(0, 200) : 'Follow-up'
  const built = await buildSuggestionStatements(db, owner, projectId, cleaned.items, cleaned.risks)
  const decisionResult = await appendDecisions(db, owner, projectId, cleaned.decisions, sourceLabel, built.statements, built.t)
  if (built.statements.length > 0) await db.batch(built.statements)

  return privateJson(c, {
    projectId,
    name: `${built.itemsAdded} item${built.itemsAdded === 1 ? '' : 's'}, ${built.risksAdded} risk${built.risksAdded === 1 ? '' : 's'}, ${decisionResult.added} decision${decisionResult.added === 1 ? '' : 's'}`,
    itemsAdded: built.itemsAdded,
    risksAdded: built.risksAdded,
    decisionsAdded: decisionResult.added,
    duplicatesSkipped: built.duplicatesSkipped,
    decisionsSkipped: decisionResult.skipped,
    decisionIssue: decisionResult.issue,
    documentId: decisionResult.documentId,
  })
})
