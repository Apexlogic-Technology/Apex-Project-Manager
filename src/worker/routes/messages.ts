import { Hono } from 'hono'

import { appOrigin, privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext, Database } from '../env'
import { inBackground, notifyThreadMessage } from '../notify'
import type { MemberRole, ThreadDetail, ThreadMessage, ThreadSummary } from '../../shared/types'
import { internalThreadCreateSchema, threadMessageSchema, threadPatchSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

// Client conversations and the support ticket queue, seen from the delivery
// side. Client accounts reach their own threads through /api/portal/threads.
export const messages = new Hono<AppContext>()

export const THREAD_LIST = `
  SELECT t.*, cl.name AS client_name, p.name AS project_name,
    (SELECT body FROM thread_messages m WHERE m.owner_sub = t.owner_sub AND m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
    (SELECT author_role FROM thread_messages m WHERE m.owner_sub = t.owner_sub AND m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_role,
    (SELECT COUNT(*) FROM thread_messages m WHERE m.owner_sub = t.owner_sub AND m.thread_id = t.id) AS message_count
  FROM threads t
  LEFT JOIN clients cl ON cl.id = t.client_id AND cl.owner_sub = t.owner_sub
  LEFT JOIN projects p ON p.id = t.project_id AND p.owner_sub = t.owner_sub`

export function mapThread(r: Record<string, unknown>, viewer: 'internal' | 'client'): ThreadSummary {
  return {
    id: r.id as string,
    clientId: r.client_id as string,
    clientName: (r.client_name as string | null) ?? null,
    projectId: (r.project_id as string | null) ?? null,
    projectName: (r.project_name as string | null) ?? null,
    kind: r.kind as ThreadSummary['kind'],
    subject: r.subject as string,
    status: r.status as ThreadSummary['status'],
    priority: (r.priority as ThreadSummary['priority']) ?? 'normal',
    createdByRole: r.created_by_role as MemberRole,
    unread: Number(viewer === 'internal' ? (r.unread_internal ?? 0) : (r.unread_client ?? 0)),
    messageCount: Number(r.message_count ?? 0),
    lastMessage: (r.last_message as string | null) ?? null,
    lastMessageRole: (r.last_message_role as MemberRole | null) ?? null,
    lastMessageAt: Number(r.last_message_at),
    createdAt: Number(r.created_at),
  }
}

export function mapMessage(r: Record<string, unknown>): ThreadMessage {
  return {
    id: r.id as string,
    threadId: r.thread_id as string,
    authorName: (r.author_name as string | null) ?? null,
    authorRole: r.author_role as MemberRole,
    body: r.body as string,
    createdAt: Number(r.created_at),
  }
}

export const cleanSubject = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 160) : '')
export const cleanBody = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 8000) : '')

/** A thread row plus its messages, or null when it is not this workspace's. */
export async function threadDetail(db: Database, owner: string, threadId: string, viewer: 'internal' | 'client', clientId?: string): Promise<ThreadDetail | null> {
  const row = await db
    .prepare(`${THREAD_LIST} WHERE t.owner_sub = ? AND t.id = ?${clientId ? ' AND t.client_id = ?' : ''}`)
    .bind(...(clientId ? [owner, threadId, clientId] : [owner, threadId]))
    .first<Record<string, unknown>>()
  if (!row) return null
  const rows = await db
    .prepare(`SELECT * FROM thread_messages WHERE owner_sub = ? AND thread_id = ? ORDER BY created_at ASC LIMIT 500`)
    .bind(owner, threadId)
    .all<Record<string, unknown>>()
  return { thread: mapThread(row, viewer), messages: rows.results.map(mapMessage) }
}

export async function insertMessage(
  db: Database,
  input: { owner: string; threadId: string; body: string; authorSub: string | null; authorName: string | null; authorRole: MemberRole },
): Promise<ThreadMessage> {
  const messageId = id()
  const t = now()
  const unreadColumn = input.authorRole === 'client' ? 'unread_internal' : 'unread_client'
  await db.batch([
    db
      .prepare(
        `INSERT INTO thread_messages (id, owner_sub, thread_id, author_sub, author_name, author_role, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(messageId, input.owner, input.threadId, input.authorSub, input.authorName, input.authorRole, input.body, t),
    db
      .prepare(`UPDATE threads SET ${unreadColumn} = ${unreadColumn} + 1, last_message_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
      .bind(t, t, input.owner, input.threadId),
  ])
  return { id: messageId, threadId: input.threadId, authorName: input.authorName, authorRole: input.authorRole, body: input.body, createdAt: t }
}

messages.get('/threads', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const where = ['t.owner_sub = ?']
  const params: unknown[] = [owner]
  const status = c.req.query('status')
  if (status === 'open' || status === 'closed') {
    where.push('t.status = ?')
    params.push(status)
  }
  const kind = c.req.query('kind')
  if (kind === 'chat' || kind === 'ticket') {
    where.push('t.kind = ?')
    params.push(kind)
  }
  const clientId = c.req.query('clientId')
  if (clientId) {
    where.push('t.client_id = ?')
    params.push(clientId)
  }
  const rows = await db
    .prepare(`${THREAD_LIST} WHERE ${where.join(' AND ')} ORDER BY t.status = 'closed', t.last_message_at DESC LIMIT 100`)
    .bind(...params)
    .all<Record<string, unknown>>()
  const unread = rows.results.reduce((sum, row) => sum + Number(row.unread_internal ?? 0), 0)
  return privateJson(c, { items: rows.results.map((row) => mapThread(row, 'internal')), unread })
})

messages.get('/threads/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const detail = await threadDetail(db, owner, c.req.param('id'), 'internal')
  if (!detail) return c.json({ error: 'Not found.' }, 404)
  if (detail.thread.unread) {
    await db.prepare(`UPDATE threads SET unread_internal = 0 WHERE owner_sub = ? AND id = ?`).bind(owner, detail.thread.id).run()
    detail.thread.unread = 0
  }
  return privateJson(c, detail)
})

messages.post('/threads', async (c) => {
  const db = c.get('db')
  const access = c.get('access')
  const owner = access.ownerSub
  const identity = c.get('identity')
  const parsed = await readJson(c, internalThreadCreateSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const subject = cleanSubject(input.subject)
  const body = cleanBody(input.body)
  if (!subject || !body) return c.json({ error: 'A subject and a message are required.' }, 400)
  const clientId = input.clientId ?? ''
  const client = await db.prepare(`SELECT id, name FROM clients WHERE owner_sub = ? AND id = ?`).bind(owner, clientId).first<{ id: string; name: string }>()
  if (!client) return c.json({ error: 'Choose a client for this conversation.' }, 400)
  let projectId: string | null = null
  if (input.projectId) {
    const project = await db
      .prepare(`SELECT id FROM projects WHERE owner_sub = ? AND client_id = ? AND id = ?`)
      .bind(owner, clientId, input.projectId)
      .first()
    if (!project) return c.json({ error: 'That project does not belong to the client.' }, 400)
    projectId = input.projectId
  }
  const kind = input.kind === 'ticket' ? 'ticket' : 'chat'
  const threadId = id()
  const t = now()
  await db.batch([
    db
      .prepare(
        `INSERT INTO threads (id, owner_sub, client_id, project_id, kind, subject, status, created_by_role, unread_internal, unread_client, last_message_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, 0, 1, ?, ?, ?)`,
      )
      .bind(threadId, owner, clientId, projectId, kind, subject, access.role, t, t, t),
    db
      .prepare(
        `INSERT INTO thread_messages (id, owner_sub, thread_id, author_sub, author_name, author_role, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id(), owner, threadId, identity.sub, identity.name ?? identity.email, access.role, body, t),
  ])
  inBackground(c, notifyThreadMessage(c.env, db, owner, threadId, 'internal', identity.name ?? identity.email, appOrigin(c.env, c.req.raw)))
  const detail = await threadDetail(db, owner, threadId, 'internal')
  return privateJson(c, detail, 201)
})

messages.post('/threads/:id/messages', async (c) => {
  const db = c.get('db')
  const access = c.get('access')
  const owner = access.ownerSub
  const identity = c.get('identity')
  const threadId = c.req.param('id')
  const thread = await db.prepare(`SELECT id, status FROM threads WHERE owner_sub = ? AND id = ?`).bind(owner, threadId).first<{ id: string; status: string }>()
  if (!thread) return c.json({ error: 'Not found.' }, 404)
  if (thread.status === 'closed') return c.json({ error: 'Reopen this thread before replying.' }, 409)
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
    authorRole: access.role,
  })
  inBackground(c, notifyThreadMessage(c.env, db, owner, threadId, 'internal', message.authorName, appOrigin(c.env, c.req.raw)))
  return privateJson(c, { message }, 201)
})

messages.patch('/threads/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const threadId = c.req.param('id')
  const parsed = await readJson(c, threadPatchSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db.prepare(`SELECT id FROM threads WHERE owner_sub = ? AND id = ?`).bind(owner, threadId).first()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (input.status && input.status !== 'open' && input.status !== 'closed') return c.json({ error: 'Status must be open or closed.' }, 400)
  if (input.priority && !['low', 'normal', 'high'].includes(input.priority)) return c.json({ error: 'Priority must be low, normal or high.' }, 400)
  await db
    .prepare(`UPDATE threads SET status = COALESCE(?, status), priority = COALESCE(?, priority), unread_internal = 0, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(input.status ?? null, input.priority ?? null, now(), owner, threadId)
    .run()
  const detail = await threadDetail(db, owner, threadId, 'internal')
  return privateJson(c, detail)
})

/** How many open conversations need an internal reply, for the sidebar badge. */
export async function unreadThreads(db: Database, owner: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COALESCE(SUM(unread_internal), 0) AS n FROM threads WHERE owner_sub = ? AND status = 'open'`)
    .bind(owner)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

