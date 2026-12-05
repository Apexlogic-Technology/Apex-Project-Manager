import { Hono } from 'hono'

import { canManageMembers } from '../access'
import { appOrigin, privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext } from '../env'
import { inBackground, notifyInvite } from '../notify'
import { provisionAccount } from '../auth'
import type { Member, MemberRole } from '../../shared/types'
import { memberInputSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

export const members = new Hono<AppContext>()

const MEMBER_SELECT = `
  SELECT m.*, c.name AS client_name
  FROM members m LEFT JOIN clients c ON c.id = m.client_id AND c.owner_sub = m.owner_sub`

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const INVITABLE = new Set<string>(['admin', 'delivery', 'client'])

function mapMember(r: Record<string, unknown>): Member {
  const role = String(r.role) as MemberRole
  return {
    id: r.id as string,
    name: (r.name as string | null) ?? null,
    email: r.email as string,
    role,
    status: r.status as Member['status'],
    clientId: (r.client_id as string | null) ?? null,
    clientName: (r.client_name as string | null) ?? null,
    lastSeenAt: r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at),
    createdAt: Number(r.created_at),
  }
}

members.get('/', async (c) => {
  const rows = await c
    .get('db')
    .prepare(
      `${MEMBER_SELECT} WHERE m.owner_sub = ?
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'delivery' THEN 2 ELSE 3 END, m.created_at ASC`,
    )
    .bind(c.get('access').ownerSub)
    .all()
  return privateJson(c, { items: (rows.results as Record<string, unknown>[]).map(mapMember) })
})

members.post('/', async (c) => {
  const access = c.get('access')
  if (!canManageMembers(access)) return c.json({ error: 'Only the workspace owner or an admin can invite people.' }, 403)
  const db = c.get('db')
  const parsed = await readJson(c, memberInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const email = input.email?.trim().toLowerCase().slice(0, 120)
  if (!email || !EMAIL.test(email)) return c.json({ error: 'A valid email address is required.' }, 400)
  if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 1024) {
    return c.json({ error: 'The initial password must be 12 to 1024 characters.' }, 400)
  }
  if (email === c.get('identity').email?.trim().toLowerCase()) return c.json({ error: 'That is your own address.' }, 400)

  const role = (input.role && INVITABLE.has(input.role) ? input.role : 'delivery') as Exclude<MemberRole, 'owner'>
  let clientId: string | null = null
  if (role === 'client') {
    if (!input.clientId) return c.json({ error: 'Choose which client this person represents.' }, 400)
    const client = await db.prepare(`SELECT id FROM clients WHERE owner_sub = ? AND id = ?`).bind(access.ownerSub, input.clientId).first()
    if (!client) return c.json({ error: 'Client not found.' }, 404)
    clientId = input.clientId
  }

  const existing = await db
    .prepare(`SELECT id, status FROM members WHERE owner_sub = ? AND email = ?`)
    .bind(access.ownerSub, email)
    .first<{ id: string; status: string }>()
  if (existing && existing.status !== 'revoked') return c.json({ error: 'That person is already in this workspace.' }, 409)

  const t = now()
  const memberId = existing?.id ?? id()
  if (existing) {
    await db
      .prepare(`UPDATE members SET role = ?, client_id = ?, status = 'invited', name = ?, updated_at = ? WHERE id = ?`)
      .bind(role, clientId, input.name?.trim().slice(0, 80) || null, t, memberId)
      .run()
  } else {
    await db
      .prepare(
        `INSERT INTO members (id, owner_sub, member_sub, email, name, role, client_id, status, last_seen_at, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, 'invited', NULL, ?, ?)`,
      )
      .bind(memberId, access.ownerSub, email, input.name?.trim().slice(0, 80) || null, role, clientId, t, t)
      .run()
  }
  const accountSub = await provisionAccount(db, { sub: existing?.id ? undefined : memberId, email, name: input.name, password: input.password })
  await db
    .prepare(`UPDATE members SET member_sub = ?, status = 'active', updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(accountSub, now(), access.ownerSub, memberId)
    .run()
  const row = await db.prepare(`${MEMBER_SELECT} WHERE m.owner_sub = ? AND m.id = ?`).bind(access.ownerSub, memberId).first()
  const member = mapMember(row as Record<string, unknown>)
  const workspace = await db.prepare(`SELECT name FROM workspaces WHERE owner_sub = ?`).bind(access.ownerSub).first<{ name: string }>()
  inBackground(
    c,
    notifyInvite(c.env, db, workspace?.name ?? 'Delivery Studio', member.email, member.role, member.clientName ?? null, appOrigin(c.env, c.req.raw)),
  )
  return privateJson(c, { member }, 201)
})

members.patch('/:id', async (c) => {
  const access = c.get('access')
  if (!canManageMembers(access)) return c.json({ error: 'Only the workspace owner or an admin can change access.' }, 403)
  const db = c.get('db')
  const memberId = c.req.param('id')
  const parsed = await readJson(c, memberInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db
    .prepare(`SELECT * FROM members WHERE owner_sub = ? AND id = ?`)
    .bind(access.ownerSub, memberId)
    .first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (existing.role === 'owner') return c.json({ error: 'The workspace owner always has full access.' }, 400)

  const role = (input.role && INVITABLE.has(input.role) ? input.role : (existing.role as string)) as Exclude<MemberRole, 'owner'>
  const clientId = role === 'client' ? ((input.clientId !== undefined ? input.clientId : existing.client_id) as string | null) : null
  if (role === 'client' && !clientId) return c.json({ error: 'Choose which client this person represents.' }, 400)
  if (role === 'client') {
    const client = await db.prepare(`SELECT id FROM clients WHERE owner_sub = ? AND id = ?`).bind(access.ownerSub, clientId).first()
    if (!client) return c.json({ error: 'Client not found.' }, 404)
  }

  await db
    .prepare(`UPDATE members SET role = ?, client_id = ?, name = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(role, clientId, input.name === undefined ? (existing.name as string | null) : input.name?.trim().slice(0, 80) || null, now(), access.ownerSub, memberId)
    .run()
  const row = await db.prepare(`${MEMBER_SELECT} WHERE m.owner_sub = ? AND m.id = ?`).bind(access.ownerSub, memberId).first()
  return privateJson(c, { member: mapMember(row as Record<string, unknown>) })
})

members.delete('/:id', async (c) => {
  const access = c.get('access')
  if (!canManageMembers(access)) return c.json({ error: 'Only the workspace owner or an admin can change access.' }, 403)
  const db = c.get('db')
  const memberId = c.req.param('id')
  const existing = await db.prepare(`SELECT role FROM members WHERE owner_sub = ? AND id = ?`).bind(access.ownerSub, memberId).first<{ role: string }>()
  if (!existing) return c.json({ error: 'Not found.' }, 404)
  if (existing.role === 'owner') return c.json({ error: 'The workspace owner cannot be removed.' }, 400)
  await db.prepare(`DELETE FROM members WHERE owner_sub = ? AND id = ?`).bind(access.ownerSub, memberId).run()
  return privateJson(c, { ok: true })
})
