import { Hono } from 'hono'

import { readFile } from 'node:fs/promises'
import { appOrigin, privateJson } from '../auth'
import { DOCUMENT_SELECT, ITEM_SELECT, MEETING_SELECT, PROJECT_SELECT, RISK_SELECT, SPRINT_SELECT, id, mapAttachment, mapDocument, mapItem, mapMeeting, mapProject, mapRisk, mapSprint, now } from '../db'
import type { AppContext, Database } from '../env'
import { INVOICE_SELECT, invoiceView, receiptHtml, type InvoiceRow } from '../invoice'
import { inBackground, notifySigned, notifyThreadMessage } from '../notify'
import { PaymentError, startInvoicePayment, verifyAndSettle } from '../payments'
import { addDays, serviceView } from '../recurrence'
import { attachmentPath, writeAttachment } from '../storage'
import { paymentSettingsView } from '../settings'
import { cleanBody, cleanSubject, insertMessage, mapThread, threadDetail, THREAD_LIST } from './messages'
import type { PortalOverview, PortalProject } from '../../shared/types'
import { portalThreadCreateSchema, threadMessageSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

// Read-only client portal. A client account is pinned to one client; every
// query below is filtered by that client so a shared project id cannot expose
// another engagement.
export const portal = new Hono<AppContext>()

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

portal.post('/attachments', async (c) => {
  if (!c.env.ATTACHMENTS_DIR) return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const clientId = c.get('access').clientId
  if (!clientId) return c.json({ error: 'Forbidden.' }, 403)
  const form = await c.req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Choose a file.' }, 400)
  if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: 'Files are limited to 10 MB.' }, 400)
  const projectId = String(form.get('projectId') ?? '')
  if (!projectId) return c.json({ error: 'Attach the file to a project.' }, 400)
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ? AND client_id = ?`).bind(owner, projectId, clientId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const attachmentId = id()
  const key = `${owner}/${attachmentId}`
  await writeAttachment(c.env.ATTACHMENTS_DIR, key, new Uint8Array(await file.arrayBuffer()))
  await db
    .prepare(`INSERT INTO attachments (id, owner_sub, key, name, size, mime, project_id, document_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(attachmentId, owner, key, file.name.slice(0, 200), file.size, file.type || 'application/octet-stream', projectId, null, now())
    .run()
  const row = await db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND id = ?`).bind(owner, attachmentId).first()
  return privateJson(c, { attachment: mapAttachment(row as Record<string, unknown>) }, 201)
})

const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'])

portal.get('/attachments/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const clientId = c.get('access').clientId
  if (!clientId) return c.json({ error: 'Forbidden.' }, 403)
  const row = await db
    .prepare(`SELECT a.key, a.name, a.mime, a.size FROM attachments a JOIN projects p ON p.id = a.project_id AND p.owner_sub = a.owner_sub WHERE a.owner_sub = ? AND a.id = ? AND p.client_id = ?`)
    .bind(owner, c.req.param('id'), clientId)
    .first<{ key: string; name: string; mime: string; size: number }>()
  if (!row) return c.json({ error: 'Attachment not found.' }, 404)
  try {
    const body = await readFile(attachmentPath(c.env.ATTACHMENTS_DIR, row.key))
    const inline = c.req.query('download') === undefined && INLINE_TYPES.has(row.mime)
    return new Response(body, {
      headers: {
        'Content-Type': row.mime,
        'Content-Length': String(body.byteLength),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${row.name.replace(/"/g, '')}"`,
      },
    })
  } catch {
    return c.json({ error: 'Attachment not found.' }, 404)
  }
})

const LIST_DOCUMENT_SELECT = `
  SELECT d.id, d.project_id, d.phase, d.kind, d.title, d.status, d.owner, d.signed_off_at, d.created_at, d.updated_at, '' AS body, p.name AS project_name
  FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub`

async function clientOf(c: { get: (key: 'access') => { ownerSub: string; clientId: string | null } }) {
  const access = c.get('access')
  return { owner: access.ownerSub, clientId: access.clientId }
}

portal.get('/', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet. Ask your delivery lead to assign one.' }, 403)

  const today = new Date(now()).toISOString().slice(0, 10)
  const [clientRow, projects, documents, risks, sprintMilestones, projectMilestones, serviceRows, deliverables, counts] = await db.batch([
    db.prepare(`SELECT id, name, industry, hue FROM clients WHERE owner_sub = ? AND id = ?`).bind(owner, clientId),
    db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.client_id = ? ORDER BY p.status = 'closed', p.updated_at DESC`).bind(owner, clientId),
    db
      .prepare(
        `${LIST_DOCUMENT_SELECT} WHERE d.owner_sub = ?
         AND d.project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)
         AND d.status <> 'draft' ORDER BY d.updated_at DESC LIMIT 40`,
      )
      .bind(owner, owner, clientId),
    db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.status <> 'closed' AND r.project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?) ORDER BY (r.likelihood * r.impact) DESC LIMIT 10`).bind(owner, owner, clientId),
    db
      .prepare(
        `SELECT s.id, s.name, s.end_date, s.status, p.id AS project_id, p.name AS project_name
         FROM sprints s JOIN projects p ON p.id = s.project_id AND p.owner_sub = s.owner_sub
         WHERE s.owner_sub = ? AND p.client_id = ? AND s.status IN ('active','planned') AND s.end_date IS NOT NULL AND s.end_date >= ?
         ORDER BY s.end_date ASC LIMIT 5`,
      )
      .bind(owner, clientId, today),
    db
      .prepare(
        `SELECT id, name AS project_name, target_date FROM projects
         WHERE owner_sub = ? AND client_id = ? AND status = 'active' AND target_date IS NOT NULL AND target_date >= ?
         ORDER BY target_date ASC LIMIT 5`,
      )
      .bind(owner, clientId, today),
    db
      .prepare(
        `SELECT s.*, cl.name AS client_name
         FROM service_agreements s LEFT JOIN clients cl ON cl.id = s.client_id AND cl.owner_sub = s.owner_sub
         WHERE s.owner_sub = ? AND s.client_id = ? AND s.status <> 'cancelled'
         ORDER BY s.next_renewal IS NULL, s.next_renewal`,
      )
      .bind(owner, clientId),
    db
      .prepare(`SELECT * FROM service_deliverables WHERE owner_sub = ? ORDER BY due_date IS NULL, due_date, created_at`)
      .bind(owner),
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM projects WHERE owner_sub = ? AND client_id = ? AND status = 'active') AS active_projects,
           (SELECT COUNT(*) FROM documents WHERE owner_sub = ? AND status = 'in_review' AND project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)) AS awaiting,
           (SELECT COUNT(*) FROM documents WHERE owner_sub = ? AND status = 'signed' AND project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)) AS signed,
           (SELECT COUNT(*) FROM risks WHERE owner_sub = ? AND status <> 'closed' AND project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)) AS open_risks`,
      )
      .bind(owner, clientId, owner, owner, clientId, owner, owner, clientId, owner, owner, clientId),
  ])

  const client = clientRow.results[0] as Record<string, unknown> | undefined
  if (!client) return c.json({ error: 'Client not found.' }, 404)
  const counters = (counts.results[0] ?? {}) as Record<string, number>
  const deliverableRows = (deliverables?.results ?? []) as Record<string, unknown>[]
  const deliverablesByService = new Map<string, any[]>()
  for (const row of deliverableRows) {
    const item = {
      id: row.id as string,
      serviceId: row.service_id as string,
      category: row.category as string,
      title: row.title as string,
      status: row.status as string,
      dueDate: (row.due_date as string | null) ?? null,
      completedAt: row.completed_at === null || row.completed_at === undefined ? null : Number(row.completed_at),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    }
    const list = deliverablesByService.get(item.serviceId) ?? []
    list.push(item)
    deliverablesByService.set(item.serviceId, list)
  }
  const services = (serviceRows.results as Record<string, unknown>[]).map((row) => ({
    ...serviceView(row),
    deliverables: deliverablesByService.get(row.id as string) ?? [],
  }))
  const recurringMonthly = services.reduce((sum, service) => sum + service.monthlyCents, 0)
  const renewalsDue = services.filter((service) => service.nextRenewal !== null && service.nextRenewal <= addDays(today, 30)).length

  const milestones = [
    ...(sprintMilestones.results as { id: string; name: string; end_date: string; status: string; project_id: string; project_name: string }[]).map((r) => ({
      id: `s-${r.id}`,
      label: `${r.name} ends`,
      detail: r.status === 'active' ? 'Sprint in progress' : 'Sprint planned',
      projectId: r.project_id,
      projectName: r.project_name,
      date: r.end_date,
    })),
    ...(projectMilestones.results as { id: string; project_name: string; target_date: string }[]).map((r) => ({
      id: `p-${r.id}`,
      label: 'Target release date',
      detail: 'Project milestone',
      projectId: r.id,
      projectName: r.project_name,
      date: r.target_date,
    })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6)

  const body: PortalOverview = {
    client: {
      id: client.id as string,
      name: client.name as string,
      industry: (client.industry as string | null) ?? null,
      hue: Number(client.hue ?? 220),
    },
    projects: (projects.results as Record<string, unknown>[]).map(mapProject),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
    milestones,
    services,
    kpis: {
      activeProjects: Number(counters.active_projects ?? 0),
      awaitingSignoff: Number(counters.awaiting ?? 0),
      signedDocuments: Number(counters.signed ?? 0),
      openRisks: Number(counters.open_risks ?? 0),
      recurringMonthly,
      renewalsDue,
    },
  }
  return privateJson(c, body)
})

async function ownedProject(db: Database, owner: string, clientId: string, projectId: string) {
  return db
    .prepare(`SELECT id FROM projects WHERE owner_sub = ? AND client_id = ? AND id = ?`)
    .bind(owner, clientId, projectId)
    .first<{ id: string }>()
}

portal.get('/projects/:id', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const projectId = c.req.param('id')
  if (!(await ownedProject(db, owner, clientId, projectId))) return c.json({ error: 'Not found.' }, 404)

  const [project, sprints, documents, items, risks, meetings, attachments] = await db.batch([
    db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.id = ?`).bind(owner, projectId),
    db.prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.project_id = ? ORDER BY s.start_date ASC`).bind(owner, projectId),
    db
      .prepare(`${LIST_DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.project_id = ? AND d.status <> 'draft' ORDER BY d.updated_at DESC`)
      .bind(owner, projectId),
    db.prepare(`${ITEM_SELECT} WHERE i.owner_sub = ? AND i.project_id = ? ORDER BY i.position ASC, i.created_at ASC`).bind(owner, projectId),
    db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.project_id = ? ORDER BY (r.likelihood * r.impact) DESC`).bind(owner, projectId),
    db
      .prepare(
        `${MEETING_SELECT} WHERE m.owner_sub = ? AND m.project_id = ?
         AND m.kind IN ('kickoff','planning','review','status','steering') ORDER BY m.held_at DESC LIMIT 20`,
      )
      .bind(owner, projectId),
    db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND project_id = ? ORDER BY created_at DESC`).bind(owner, projectId),
  ])

  const body: PortalProject & { attachments: ReturnType<typeof mapAttachment>[] } = {
    project: mapProject(project.results[0] as Record<string, unknown>),
    sprints: (sprints.results as Record<string, unknown>[]).map(mapSprint),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
    items: (items.results as Record<string, unknown>[]).map(mapItem),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
    meetings: (meetings.results as Record<string, unknown>[]).map(mapMeeting),
    attachments: (attachments.results as Record<string, unknown>[]).map(mapAttachment),
  }
  return privateJson(c, body)
})

portal.get('/documents/:id', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const row = await db
    .prepare(
      `${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ? AND d.status <> 'draft'
       AND d.project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)`,
    )
    .bind(owner, c.req.param('id'), owner, clientId)
    .first()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  return privateJson(c, { document: mapDocument(row as Record<string, unknown>) })
})

// A client may sign a document that the delivery team has put into review. The
// portal guard allows this one mutation; status is pinned to 'signed'.
portal.post('/documents/:id/sign', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const documentId = c.req.param('id')
  const existing = await db
    .prepare(
      `SELECT d.id, d.status FROM documents d
       WHERE d.owner_sub = ? AND d.id = ?
       AND d.project_id IN (SELECT id FROM projects WHERE owner_sub = ? AND client_id = ?)`,
    )
    .bind(owner, documentId, owner, clientId)
    .first<{ id: string; status: string }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (existing.status === 'signed') return c.json({ error: 'Already signed off.' }, 409)
  if (existing.status !== 'in_review') return c.json({ error: 'This document is not awaiting your sign-off yet.' }, 409)

  const ip = (c.req.header('x-forwarded-for') ?? '').split(',')[0]?.trim() || c.req.header('cf-connecting-ip') || null
  const agent = c.req.header('user-agent')?.slice(0, 200) || null
  await db.prepare(`UPDATE documents SET status = 'signed', signed_off_at = ?, signed_off_ip = ?, signed_off_agent = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(now(), ip, agent, now(), owner, documentId).run()
  const row = await db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first()
  inBackground(c, notifySigned(c.env, db, owner, documentId, c.get('identity').email ?? null, appOrigin(c.env, c.req.raw)))
  return privateJson(c, { document: mapDocument(row as Record<string, unknown>) })
})

// Conversations and support tickets. A client contact sees only threads pinned
// to their own client, and may open a new ticket or reply to an open one.

portal.get('/threads', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const rows = await db
    .prepare(`${THREAD_LIST} WHERE t.owner_sub = ? AND t.client_id = ? ORDER BY t.status = 'closed', t.last_message_at DESC LIMIT 100`)
    .bind(owner, clientId)
    .all<Record<string, unknown>>()
  return privateJson(c, { items: rows.results.map((row) => mapThread(row, 'client')) })
})

portal.get('/threads/:id', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const detail = await threadDetail(db, owner, c.req.param('id'), 'client', clientId)
  if (!detail) return c.json({ error: 'Not found.' }, 404)
  if (detail.thread.unread) {
    await db.prepare(`UPDATE threads SET unread_client = 0 WHERE owner_sub = ? AND id = ?`).bind(owner, detail.thread.id).run()
    detail.thread.unread = 0
  }
  return privateJson(c, detail)
})

portal.post('/threads', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const identity = c.get('identity')
  const parsed = await readJson(c, portalThreadCreateSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const subject = cleanSubject(input.subject)
  const body = cleanBody(input.body)
  if (!subject || !body) return c.json({ error: 'Give your request a subject and describe it.' }, 400)
  let projectId: string | null = null
  if (input.projectId) {
    const project = await db
      .prepare(`SELECT id FROM projects WHERE owner_sub = ? AND client_id = ? AND id = ?`)
      .bind(owner, clientId, input.projectId)
      .first()
    if (!project) return c.json({ error: 'That project is not yours.' }, 400)
    projectId = input.projectId
  }
  const kind = input.kind === 'chat' ? 'chat' : 'ticket'
  const threadId = id()
  const t = now()
  await db.batch([
    db
      .prepare(
        `INSERT INTO threads (id, owner_sub, client_id, project_id, kind, subject, status, created_by_role, unread_internal, unread_client, last_message_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', 'client', 1, 0, ?, ?, ?)`,
      )
      .bind(threadId, owner, clientId, projectId, kind, subject, t, t, t),
    db
      .prepare(
        `INSERT INTO thread_messages (id, owner_sub, thread_id, author_sub, author_name, author_role, body, created_at)
         VALUES (?, ?, ?, ?, ?, 'client', ?, ?)`,
      )
      .bind(id(), owner, threadId, identity.sub, identity.name ?? identity.email, body, t),
  ])
  inBackground(c, notifyThreadMessage(c.env, db, owner, threadId, 'client', identity.name ?? identity.email ?? null, appOrigin(c.env, c.req.raw)))
  const detail = await threadDetail(db, owner, threadId, 'client', clientId)
  return privateJson(c, detail, 201)
})

// Invoices the client can see and pay. Drafts stay inside the workspace until
// the team issues them.

portal.get('/invoices', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const rows = await db
    .prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.client_id = ? AND i.status <> 'draft' ORDER BY i.created_at DESC LIMIT 100`)
    .bind(owner, clientId)
    .all<InvoiceRow>()
  const payments = await paymentSettingsView(db, c.env)
  return privateJson(c, {
    items: rows.results.map(invoiceView),
    payments: { configured: payments.configured, testMode: payments.testMode, publicKey: payments.publicKey },
  })
})

portal.get('/invoices/:id/receipt', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const invoice = await db
    .prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.client_id = ? AND i.id = ?`)
    .bind(owner, clientId, c.req.param('id'))
    .first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Not found.' }, 404)
  if (invoice.status !== 'paid') return c.json({ error: 'A receipt is available once the invoice is paid.' }, 409)
  const rows = await db
    .prepare(`SELECT description, amount_cents FROM invoice_lines WHERE owner_sub = ? AND invoice_id = ? ORDER BY id`)
    .bind(owner, invoice.id)
    .all<{ description: string; amount_cents: string | number }>()
  const body = receiptHtml(invoice, rows.results.map((row) => ({ description: row.description, amountCents: Number(row.amount_cents) })))
  c.header('Content-Type', 'text/html; charset=utf-8')
  c.header('Content-Disposition', `inline; filename="${invoice.invoice_number}-receipt.html"`)
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
  return c.body(body)
})

portal.post('/invoices/:id/pay', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const invoice = await db
    .prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.client_id = ? AND i.id = ?`)
    .bind(owner, clientId, c.req.param('id'))
    .first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Not found.' }, 404)
  try {
    const { authorizationUrl } = await startInvoicePayment({
      env: c.env,
      db,
      ownerSub: owner,
      invoice: {
        id: invoice.id,
        invoiceNumber: invoice.invoice_number,
        totalCents: Number(invoice.total_cents),
        currency: invoice.currency,
        status: invoice.status,
      },
      email: c.get('identity').email,
      origin: appOrigin(c.env, c.req.raw),
    })
    return privateJson(c, { authorizationUrl })
  } catch (error) {
    const status = error instanceof PaymentError ? error.status : 502
    return c.json({ error: error instanceof Error ? error.message : 'Could not start the payment.' }, status as never)
  }
})

// Paystack sends the browser back here after checkout. The reference is looked
// up against this client's own invoices, then verified with Paystack before the
// invoice is marked paid — a forged query string cannot settle anything.
portal.get('/payments/callback', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  const origin = appOrigin(c.env, c.req.raw)
  const reference = c.req.query('reference')
  if (!clientId || !reference || reference.length > 128) return c.redirect(`${origin}/invoices?payment=invalid`, 302)
  const payment = await db
    .prepare(
      `SELECT p.id FROM payments p
       JOIN invoices i ON i.id = p.invoice_id AND i.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? AND p.reference = ? AND i.client_id = ?`,
    )
    .bind(owner, reference, clientId)
    .first()
  if (!payment) return c.redirect(`${origin}/invoices?payment=invalid`, 302)
  try {
    const result = await verifyAndSettle(c.env, db, reference)
    return c.redirect(`${origin}/invoices?payment=${result.settled ? 'success' : 'failed'}`, 302)
  } catch (error) {
    console.error('payments', error instanceof Error ? error.message : error)
    return c.redirect(`${origin}/invoices?payment=unknown`, 302)
  }
})

portal.post('/threads/:id/messages', async (c) => {
  const db = c.get('db')
  const { owner, clientId } = await clientOf(c)
  if (!clientId) return c.json({ error: 'This account is not linked to a client yet.' }, 403)
  const identity = c.get('identity')
  const threadId = c.req.param('id')
  const thread = await db
    .prepare(`SELECT id, status FROM threads WHERE owner_sub = ? AND client_id = ? AND id = ?`)
    .bind(owner, clientId, threadId)
    .first<{ id: string; status: string }>()
  if (!thread) return c.json({ error: 'Not found.' }, 404)
  if (thread.status === 'closed') return c.json({ error: 'This request is closed. Open a new one to continue.' }, 409)
  const parsed = await readJson(c, threadMessageSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const body = cleanBody(input.body)
  if (!body) return c.json({ error: 'Write a message first.' }, 400)
  const message = await insertMessage(db, {
    owner,
    threadId,
    body,
    authorSub: identity.sub,
    authorName: identity.name ?? identity.email ?? null,
    authorRole: 'client',
  })
  inBackground(c, notifyThreadMessage(c.env, db, owner, threadId, 'client', message.authorName, appOrigin(c.env, c.req.raw)))
  return privateJson(c, { message }, 201)
})
