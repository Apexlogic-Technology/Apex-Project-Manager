import type { Database, Identity } from './env'

import type { MemberRole } from '../shared/types'

// Who is calling, and which workspace do their rows belong to? Internal roles
// act on the workspace owner's data; a client member is pinned to one client and
// only gets the portal routes.
export interface Access {
  role: MemberRole
  ownerSub: string
  clientId: string | null
  canWrite: boolean
  memberId: string | null
}

const MEMBER_ROLES = new Set<string>(['admin', 'delivery', 'client'])

const asMemberRole = (role: string): MemberRole => (MEMBER_ROLES.has(role) ? (role as MemberRole) : 'delivery')

const ownerAccess = (ownerSub: string, memberId: string | null = null): Access => ({
  role: 'owner',
  ownerSub,
  clientId: null,
  canWrite: true,
  memberId,
})

/**
 * Resolution order:
 *  1. an owner row for this account (the account that created the workspace),
 *  2. a workspace this account already owns,
 *  3. an invitation for this email address,
 *  4. a new workspace of their own (owners are created on first open).
 *
 * Because a user can only hold one workspace for now, an account that already
 * owns a workspace keeps it even if it was also invited elsewhere.
 */
export async function resolveAccess(db: Database | undefined, user: Identity): Promise<Access> {
  if (!db) return ownerAccess(user.sub)

  const own = await db
    .prepare(`SELECT id, owner_sub FROM members WHERE member_sub = ? AND role = 'owner' AND status <> 'revoked' LIMIT 1`)
    .bind(user.sub)
    .first<{ id: string; owner_sub: string }>()
  if (own) return ownerAccess(own.owner_sub, own.id)

  const workspace = await db.prepare(`SELECT owner_sub FROM workspaces WHERE owner_sub = ?`).bind(user.sub).first<{ owner_sub: string }>()
  if (workspace) return ownerAccess(user.sub)

  const email = user.email?.trim().toLowerCase()
  if (email) {
    const invite = await db
      .prepare(
        `SELECT id, owner_sub, role, client_id, status FROM members
         WHERE email = ? AND role <> 'owner' AND status <> 'revoked' ORDER BY created_at ASC LIMIT 1`,
      )
      .bind(email)
      .first<{ id: string; owner_sub: string; role: string; client_id: string | null; status: string }>()
    if (invite) {
      if (invite.status === 'invited') {
        await db.prepare(`UPDATE members SET status = 'active', last_seen_at = ?, updated_at = ? WHERE id = ?`).bind(Date.now(), Date.now(), invite.id).run()
      } else {
        await db.prepare(`UPDATE members SET last_seen_at = ? WHERE id = ?`).bind(Date.now(), invite.id).run()
      }
      const role = asMemberRole(invite.role)
      return {
        role,
        ownerSub: invite.owner_sub,
        clientId: role === 'client' ? invite.client_id : null,
        canWrite: role !== 'client',
        memberId: invite.id,
      }
    }
  }

  return ownerAccess(user.sub)
}

export const isInternal = (access: Access) => access.role === 'owner' || access.role === 'admin' || access.role === 'delivery'
export const canManageMembers = (access: Access) => access.role === 'owner' || access.role === 'admin'
