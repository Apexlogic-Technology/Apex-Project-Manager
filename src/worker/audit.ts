import type { Access } from './access'
import type { Database } from './env'
import { id as newId, now } from './db'

// Entities as they appear in the URL path, mapped to a readable noun.
const ENTITY_LABELS: Record<string, string> = {
  clients: 'client',
  projects: 'project',
  sprints: 'sprint',
  items: 'backlog item',
  documents: 'document',
  risks: 'risk',
  meetings: 'ceremony',
  attachments: 'attachment',
  members: 'member',
  workspace: 'workspace',
  portal: 'portal',
  export: 'export',
  threads: 'conversation',
  settings: 'settings',
  branding: 'branding',
  billing: 'invoice',
  ai: 'document import',
}

export function entityLabel(segment: string): string {
  return ENTITY_LABELS[segment] ?? (segment.replace(/s$/, '') || 'record')
}

export function actionFor(method: string, body: Record<string, unknown> | null): string {
  if (method === 'DELETE') return 'deleted'
  if (typeof body?.authorizationUrl === 'string') return 'opened a payment link for'
  // Sign-off, payment and kick-off read better than a generic update.
  if (body?.status === 'signed') return 'signed off'
  if (body?.status === 'paid') return 'recorded payment for'
  if (method === 'POST') return 'created'
  if (body?.status === 'active') return 'started'
  return 'updated'
}

const NESTED = ['document', 'attachment', 'project', 'item', 'risk', 'meeting', 'sprint', 'client', 'member', 'thread', 'message', 'invoice', 'payment'] as const

export type MutationRecord = Record<string, unknown>

/** The route returns the affected record under its own key; unwrap it. */
export function unwrap(body: MutationRecord | null): MutationRecord {
  if (!body) return {}
  for (const key of NESTED) {
    const value = body[key]
    if (value && typeof value === 'object') return value as MutationRecord
  }
  return body
}

export function titleOf(record: MutationRecord): string | null {
  for (const key of ['title', 'name', 'email'] as const) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120)
  }
  return null
}

export interface AuditEntryInput {
  access: Access
  actor: { sub: string; name?: string; email?: string }
  action: string
  entity: string
  entityId: string | null
  projectId: string | null
  summary: string
}

export async function recordAudit(db: Database, input: AuditEntryInput): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO audit (id, owner_sub, actor_sub, actor_name, actor_email, actor_role, action, entity, entity_id, project_id, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        newId(),
        input.access.ownerSub,
        input.actor.sub,
        input.actor.name?.slice(0, 80) ?? null,
        input.actor.email?.slice(0, 120) ?? null,
        input.access.role,
        input.action,
        input.entity,
        input.entityId,
        input.projectId,
        input.summary.slice(0, 240),
        now(),
      )
      .run()
  } catch (error) {
    // Never fail the user's change because the trail could not be written.
    console.error('audit', error)
  }
}

import type { MiddlewareHandler } from 'hono'

import type { AppContext } from './env'

/**
 * Records every successful mutation with the actor, the entity it touched and
 * (where the response carries one) the owning project, so project activity and
 * the audit view can be built from one place. Runs after the route has handled
 * the request; failures never affect the response.
 */
export const auditTrail: MiddlewareHandler<AppContext> = async (c, next) => {
  await next()
  const method = c.req.method
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return
  // AI extract and preview calls return suggestions but write nothing. Only the
  // apply endpoints belong in the activity trail.
  if (c.req.path.startsWith('/api/ai/') && !c.req.path.endsWith('/apply') && !c.req.path.endsWith('/document-apply')) return
  if (c.res.status >= 400) return
  const access = c.get('access')
  const identity = c.get('identity')
  const db = c.get('db')
  if (!access || !identity || !db) return

  let body: MutationRecord | null = null
  try {
    if (c.res.status !== 204) body = (await c.res.clone().json()) as MutationRecord
  } catch {
    body = null
  }

  const segments = c.req.path.replace(/^\/api\/?/, '').split('/')
  const entity = entityLabel(segments[0] === 'portal' ? (segments[1] ?? 'portal') : (segments[0] ?? ''))
  const record = unwrap(body)
  const entityId = typeof record.id === 'string' ? record.id : null
  const projectId = entity === 'project' ? entityId : typeof record.projectId === 'string' ? record.projectId : null
  const title = titleOf(record)
  // The status that decides the verb (“signed off”, “started”) lives on the
  // record, not on the envelope the route returns.
  const action = actionFor(method, record)
  const summary = `${action} ${entity}${title ? ` “${title}”` : ''}`

  const pending = recordAudit(db, { access, actor: identity, action, entity, entityId, projectId, summary })
  try {
    c.executionCtx.waitUntil(pending)
  } catch {
    await pending
  }
}
