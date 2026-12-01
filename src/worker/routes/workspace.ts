import { Hono } from 'hono'

import { canManageMembers } from '../access'
import { privateJson } from '../auth'
import { PROJECT_SELECT, RISK_SELECT, mapDocument, mapProject, mapRisk, now } from '../db'
import type { AppContext, Database, Identity } from '../env'
import { emailEnabled } from '../notify'
import { unreadThreads } from './messages'
import { brandingFor } from '../settings'
import { clearWorkspace, seedWorkspace } from '../seed'
import { GATE_DOCUMENTS, PROJECT_PHASES, type ActivityEntry, type Me, type Overview } from '../../shared/types'

export const workspace = new Hono<AppContext>()

async function ensureWorkspace(db: Database, user: Identity, name: string, seedDemoData: boolean) {
  const owner = user.sub
  let row = await db
    .prepare(`SELECT name, seeded_at FROM workspaces WHERE owner_sub = ?`)
    .bind(owner)
    .first<{ name: string; seeded_at: number | null }>()
  if (!row) {
    const inserted = await db
      .prepare(`INSERT INTO workspaces (owner_sub, name, created_at) VALUES (?, ?, ?) ON CONFLICT (owner_sub) DO NOTHING`)
      .bind(owner, name, now())
      .run()
    if (seedDemoData && inserted.meta.changes === 1) await seedWorkspace(db, owner)
    row = await db
      .prepare(`SELECT name, seeded_at FROM workspaces WHERE owner_sub = ?`)
      .bind(owner)
      .first<{ name: string; seeded_at: number | null }>()
    if (!row) throw new Error('Workspace initialization failed')
  }
  // The owner always has a member row, so the team list is complete and access
  // resolution can recognise them if their sign-in email changes.
  await db
    .prepare(
      `INSERT INTO members (id, owner_sub, member_sub, email, name, role, client_id, status, last_seen_at, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, 'owner', NULL, 'active', ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM members WHERE owner_sub = ? AND role = 'owner')
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      owner,
      owner,
      (user.email ?? `${owner}@members.local`).toLowerCase(),
      user.name ?? null,
      now(),
      now(),
      now(),
      owner,
    )
    .run()
  return row
}

workspace.get('/me', async (c) => {
  const db = c.get('db')
  const identity = c.get('identity')
  const access = c.get('access')
  // Only the account that owns the workspace may provision one. A member (or a
  // client contact) opening /me must never create a workspace of their own,
  // which would make them an owner on their next request.
  const ws =
    access.role === 'owner'
      ? await ensureWorkspace(db, identity, `${identity.name?.split(' ')[0] ?? 'Your'}'s delivery portfolio`, c.env.SEED_DEMO_DATA === 'true')
      : ((await db
          .prepare(`SELECT name, seeded_at FROM workspaces WHERE owner_sub = ?`)
          .bind(access.ownerSub)
          .first<{ name: string; seeded_at: number | null }>()) ?? { name: 'Delivery Studio', seeded_at: null })

  let clientName: string | null = null
  if (access.clientId) {
    const client = await db
      .prepare(`SELECT name FROM clients WHERE owner_sub = ? AND id = ?`)
      .bind(access.ownerSub, access.clientId)
      .first<{ name: string }>()
    clientName = client?.name ?? null
  }

  const branding = await brandingFor(db, access.ownerSub)

  const body: Me = {
    user: {
      sub: identity.sub,
      name: identity.name,
      email: identity.email,
      picture: identity.picture,
      passwordResetRequired: Boolean(identity.passwordResetRequired),
      totpEnabled: Boolean(identity.totpEnabled),
    },
    workspace: { name: ws.name, seededAt: ws.seeded_at },
    membership: { role: access.role, clientId: access.clientId, clientName },
    capabilities: {
      database: true,
      files: Boolean(c.env.ATTACHMENTS_DIR),
      auth: 'password',
      email: await emailEnabled(c.env, db),
    },
    branding: { tagline: branding.tagline, logoUrl: branding.logoUrl },
    unreadMessages: access.role === 'client' ? 0 : await unreadThreads(db, access.ownerSub),
  }
  return privateJson(c, body)
})

// The audit trail, newest first. Internal roles only; client accounts are
// confined to the portal by the API guard.
workspace.get('/activity', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const projectId = c.req.query('projectId')
  const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 50)))
  const rows = projectId
    ? await db
        .prepare(`SELECT * FROM audit WHERE owner_sub = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?`)
        .bind(owner, projectId, limit)
        .all()
    : await db.prepare(`SELECT * FROM audit WHERE owner_sub = ? ORDER BY created_at DESC LIMIT ?`).bind(owner, limit).all()
  const items: ActivityEntry[] = (rows.results as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    actorName: (r.actor_name as string | null) ?? null,
    actorEmail: (r.actor_email as string | null) ?? null,
    actorRole: r.actor_role as ActivityEntry['actorRole'],
    action: r.action as string,
    entity: r.entity as string,
    entityId: (r.entity_id as string | null) ?? null,
    projectId: (r.project_id as string | null) ?? null,
    summary: r.summary as string,
    createdAt: Number(r.created_at),
  }))
  return privateJson(c, { items })
})

workspace.patch('/workspace', async (c) => {
  const { name } = await c.req.json<{ name?: string }>()
  const clean = name?.trim().slice(0, 60)
  if (!clean) return c.json({ error: 'Name is required.' }, 400)
  await c.get('db').prepare(`UPDATE workspaces SET name = ? WHERE owner_sub = ?`).bind(clean, c.get('user').sub).run()
  return privateJson(c, { ok: true })
})

workspace.post('/workspace/reset', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  await clearWorkspace(db, owner)
  await seedWorkspace(db, owner)
  return privateJson(c, { ok: true })
})

workspace.delete('/workspace/data', async (c) => {
  await clearWorkspace(c.get('db'), c.get('user').sub)
  return privateJson(c, { ok: true })
})

workspace.get('/backup-settings', async (c) => {
  const setting = await c.get('db').prepare(`SELECT value FROM app_settings WHERE key = 'backup_retention_days'`).first<{ value: string }>()
  return privateJson(c, { retentionDays: Number(setting?.value ?? 30) })
})

workspace.patch('/backup-settings', async (c) => {
  if (!canManageMembers(c.get('access'))) return c.json({ error: 'Only an owner or admin can change backup settings.' }, 403)
  const input = await c.req.json<{ retentionDays?: unknown }>()
  if (!Number.isInteger(input.retentionDays) || Number(input.retentionDays) < 1 || Number(input.retentionDays) > 3650) {
    return c.json({ error: 'Backup retention must be between 1 and 3650 days.' }, 400)
  }
  await c
    .get('db')
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('backup_retention_days', ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    )
    .bind(String(input.retentionDays), now())
    .run()
  return privateJson(c, { retentionDays: input.retentionDays })
})

workspace.get('/overview', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const t = now()
  const today = new Date(t).toISOString().slice(0, 10)
  const gateKeys = GATE_DOCUMENTS.map((d) => d.key)
  const gatePlaceholders = gateKeys.map(() => '?').join(', ')

  const [active, atRisk, budget, openItems, doneSprint, pendingSignoff, openRisks, phases, velocity, budgetByProject, attention, milestoneSprints, milestoneProjects, recentDocs, risks] =
    await db.batch([
      db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE owner_sub = ? AND status = 'active'`).bind(owner),
      db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE owner_sub = ? AND status = 'active' AND health IN ('amber','red')`).bind(owner),
      db.prepare(`SELECT COALESCE(SUM(budget),0) AS b, COALESCE(SUM(spent),0) AS s FROM projects WHERE owner_sub = ? AND status <> 'closed'`).bind(owner),
      db.prepare(`SELECT COUNT(*) AS n FROM items WHERE owner_sub = ? AND status <> 'done'`).bind(owner),
      db
        .prepare(
          `SELECT COALESCE(SUM(points),0) AS p FROM items WHERE owner_sub = ? AND status = 'done'
           AND sprint_id IN (SELECT id FROM sprints WHERE owner_sub = ? AND status = 'active')`,
        )
        .bind(owner, owner),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM documents d JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
           WHERE d.owner_sub = ? AND d.status IN ('draft','in_review') AND p.status <> 'closed' AND d.kind IN (${gatePlaceholders})`,
        )
        .bind(owner, ...gateKeys),
      db.prepare(`SELECT COUNT(*) AS n FROM risks WHERE owner_sub = ? AND status <> 'closed'`).bind(owner),
      db.prepare(`SELECT phase, COUNT(*) AS n FROM projects WHERE owner_sub = ? AND status <> 'closed' GROUP BY phase`).bind(owner),
      db
        .prepare(
          `SELECT name, completed_points FROM sprints WHERE owner_sub = ? AND status = 'completed'
           ORDER BY COALESCE(end_date, '') DESC LIMIT 6`,
        )
        .bind(owner),
      db
        .prepare(`SELECT id, name, budget, spent, health FROM projects WHERE owner_sub = ? AND status <> 'closed' ORDER BY budget DESC LIMIT 6`)
        .bind(owner),
      db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.status = 'active' AND p.health <> 'green' ORDER BY p.health DESC LIMIT 4`).bind(owner),
      db
        .prepare(
          `SELECT s.id, s.name, s.end_date, s.status, p.id AS project_id, p.name AS project_name FROM sprints s
           JOIN projects p ON p.id = s.project_id AND p.owner_sub = s.owner_sub
           WHERE s.owner_sub = ? AND s.status IN ('active','planned') AND s.end_date IS NOT NULL AND s.end_date >= ?
           ORDER BY s.end_date ASC LIMIT 6`,
        )
        .bind(owner, today),
      db
        .prepare(
          `SELECT id, name AS project_name, target_date FROM projects
           WHERE owner_sub = ? AND status = 'active' AND target_date IS NOT NULL AND target_date >= ?
           ORDER BY target_date ASC LIMIT 4`,
        )
        .bind(owner, today),
      db
        .prepare(
          `SELECT d.id, d.project_id, d.phase, d.kind, d.title, d.status, d.owner, d.signed_off_at, d.created_at, d.updated_at, '' AS body, p.name AS project_name
           FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
           WHERE d.owner_sub = ? ORDER BY d.updated_at DESC LIMIT 5`,
        )
        .bind(owner),
      db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.status <> 'closed' ORDER BY (r.likelihood * r.impact) DESC LIMIT 5`).bind(owner),
    ])

  const milestones = [
    ...(milestoneSprints.results as { id: string; name: string; end_date: string; status: string; project_id: string; project_name: string }[]).map((r) => ({
      id: `s-${r.id}`,
      label: `${r.name} ends`,
      detail: r.status === 'active' ? 'Sprint in progress' : 'Sprint planned',
      projectId: r.project_id,
      projectName: r.project_name,
      date: r.end_date,
    })),
    ...(milestoneProjects.results as { id: string; project_name: string; target_date: string }[]).map((r) => ({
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

  const phaseRows = phases.results as { phase: string; n: number }[]
  const body: Overview = {
    kpis: {
      activeProjects: Number((active.results[0] as { n: number }).n),
      atRisk: Number((atRisk.results[0] as { n: number }).n),
      budgetTotal: Number((budget.results[0] as { b: number }).b),
      budgetSpent: Number((budget.results[0] as { s: number }).s),
      openItems: Number((openItems.results[0] as { n: number }).n),
      doneThisSprint: Number((doneSprint.results[0] as { p: number }).p),
      pendingSignoff: Number((pendingSignoff.results[0] as { n: number }).n),
      openRisks: Number((openRisks.results[0] as { n: number }).n),
    },
    phases: PROJECT_PHASES.map((phase) => ({
      phase: phase.key,
      count: Number(phaseRows.find((r) => r.phase === phase.key)?.n ?? 0),
    })),
    velocity: (velocity.results as { name: string; completed_points: number }[])
      .slice()
      .reverse()
      .map((r) => ({ label: r.name.replace(/^Sprint\s*/i, 'S'), value: Number(r.completed_points) })),
    budgetByProject: (budgetByProject.results as { id: string; name: string; budget: number; spent: number; health: 'green' }[]).map((r) => ({
      id: r.id,
      name: r.name,
      budget: Number(r.budget),
      spent: Number(r.spent),
      health: r.health,
    })),
    attention: (attention.results as Record<string, unknown>[]).map(mapProject),
    milestones,
    recentDocs: (recentDocs.results as Record<string, unknown>[]).map(mapDocument),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
  }
  return privateJson(c, body)
})

workspace.get('/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  if (q.length < 1) return privateJson(c, { projects: [], clients: [], documents: [], items: [] })
  const db = c.get('db')
  const owner = c.get('user').sub
  const like = `%${q.replace(/[%_]/g, '')}%`
  const [projects, clients, documents, items] = await db.batch([
    db.prepare(`SELECT id, name, code, phase FROM projects WHERE owner_sub = ? AND (name LIKE ? OR code LIKE ?) ORDER BY updated_at DESC LIMIT 5`).bind(owner, like, like),
    db.prepare(`SELECT id, name, industry, hue FROM clients WHERE owner_sub = ? AND name LIKE ? ORDER BY name LIMIT 5`).bind(owner, like),
    db.prepare(`SELECT id, project_id, title, status, kind FROM documents WHERE owner_sub = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 5`).bind(owner, like),
    db.prepare(`SELECT id, project_id, title, status, type FROM items WHERE owner_sub = ? AND title LIKE ? ORDER BY updated_at DESC LIMIT 5`).bind(owner, like),
  ])
  return privateJson(c, {
    projects: projects.results,
    clients: clients.results,
    documents: documents.results,
    items: items.results,
  })
})
