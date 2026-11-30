import { Hono } from 'hono'
import { readFile } from 'node:fs/promises'

import { privateJson } from '../auth'
import { id, mapAttachment, now } from '../db'
import type { AppContext } from '../env'
import { attachmentPath, deleteAttachments, writeAttachment } from '../storage'

// Attachment metadata is owner-scoped; the stored path is never exposed.
export const attachments = new Hono<AppContext>()

const MAX_BYTES = 10 * 1024 * 1024
// Only formats a browser renders safely are served inline; anything else
// (HTML, SVG, scripts) is forced to a download on the app's own origin.
const INLINE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'])

attachments.onError((error, c) => {
  const status = (error as { status?: number }).status
  if (status === 503) return c.json({ error: 'storage_missing', message: error.message }, 503)
  console.error(error)
  return c.json({ error: 'Something went wrong.' }, 500)
})

attachments.post('/', async (c) => {
  if (!c.env.ATTACHMENTS_DIR) return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
  const db = c.get('db')
  const owner = c.get('user').sub
  const form = await c.req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'Choose a file.' }, 400)
  if (file.size > MAX_BYTES) return c.json({ error: 'Files are limited to 10 MB.' }, 400)
  const projectId = String(form.get('projectId') ?? '') || null
  const documentId = String(form.get('documentId') ?? '') || null
  if (!projectId && !documentId) return c.json({ error: 'Attach the file to a project or a document.' }, 400)

  if (projectId) {
    const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(owner, projectId).first()
    if (!project) return c.json({ error: 'Project not found.' }, 404)
  }
  if (documentId) {
    const document = await db.prepare(`SELECT id FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId).first()
    if (!document) return c.json({ error: 'Document not found.' }, 404)
  }

  const attachmentId = id()
  const key = `${owner}/${attachmentId}`
  await writeAttachment(c.env.ATTACHMENTS_DIR, key, new Uint8Array(await file.arrayBuffer()))
  await db
    .prepare(
      `INSERT INTO attachments (id, owner_sub, key, name, size, mime, project_id, document_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(attachmentId, owner, key, file.name.slice(0, 200), file.size, file.type || 'application/octet-stream', projectId, documentId, now())
    .run()
  const row = await db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND id = ?`).bind(owner, attachmentId).first()
  return privateJson(c, { attachment: mapAttachment(row as Record<string, unknown>) }, 201)
})

attachments.get('/:id', async (c) => {
  if (!c.env.ATTACHMENTS_DIR) return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
  const owner = c.get('user').sub
  const row = await c
    .get('db')
    .prepare(`SELECT key, name, mime FROM attachments WHERE owner_sub = ? AND id = ?`)
    .bind(owner, c.req.param('id'))
    .first<{ key: string; name: string; mime: string }>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  let body: Buffer
  try {
    body = await readFile(attachmentPath(c.env.ATTACHMENTS_DIR, row.key))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return c.json({ error: 'Not found.' }, 404)
    throw error
  }
  const inline = c.req.query('download') === undefined && INLINE_TYPES.has(row.mime)
  return new Response(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer, {
    headers: {
      'Content-Type': inline ? row.mime : 'application/octet-stream',
      'Content-Length': String(body.byteLength),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
})

attachments.delete('/:id', async (c) => {
  if (!c.env.ATTACHMENTS_DIR) return c.json({ error: 'storage_missing', message: 'ATTACHMENTS_DIR is not configured.' }, 503)
  const db = c.get('db')
  const owner = c.get('user').sub
  const row = await db.prepare(`SELECT key FROM attachments WHERE owner_sub = ? AND id = ?`).bind(owner, c.req.param('id')).first<{ key: string }>()
  if (!row) return c.json({ error: 'Not found.' }, 404)
  await deleteAttachments(c.env.ATTACHMENTS_DIR, [row.key])
  await db.prepare(`DELETE FROM attachments WHERE owner_sub = ? AND id = ?`).bind(owner, c.req.param('id')).run()
  return privateJson(c, { ok: true })
})
