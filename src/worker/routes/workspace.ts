import { Hono } from 'hono'

import { canManageMembers } from '../access'
import { privateJson } from '../auth'
import { PROJECT_SELECT, RISK_SELECT, mapDocument, mapProject, mapRisk, now } from '../db'
import type { AppContext, Database, Identity } from '../env'
import { emailEnabled } from '../notify'
import { addDays, monthlyCents } from '../recurrence'
import { unreadThreads } from './messages'
import { brandingFor, gateDocumentsFor, resolveAiProvider, saveGateDocuments } from '../settings'
import { clearWorkspace, seedWorkspace } from '../seed'
import { PROJECT_PHASES, type ActivityEntry, type Me, type NotificationItem, type Overview } from '../../shared/types'
import { backupRetentionSchema, gateDocumentsSchema, workspaceNameSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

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
      ai: Boolean(await resolveAiProvider(db, c.env)),
    },
    branding: { tagline: branding.tagline, logoUrl: branding.logoUrl },
    gateDocuments: await gateDocumentsFor(db),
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
  const parsed = await readJson(c, workspaceNameSchema)
  if (!parsed.success) return parsed.response
  const { name } = parsed.data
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

workspace.get('/gate-documents', async (c) => {
  return privateJson(c, { keys: await gateDocumentsFor(c.get('db')) })
})

workspace.patch('/gate-documents', async (c) => {
  if (!canManageMembers(c.get('access'))) {
    return c.json({ error: 'Only an owner or admin can change which documents gate a phase.' }, 403)
  }
  const parsed = await readJson(c, gateDocumentsSchema)
  if (!parsed.success) return parsed.response
  try {
    return privateJson(c, { keys: await saveGateDocuments(c.get('db'), parsed.data.keys) })
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not save the gate documents.' }, 400)
  }
})

// One list for the header bell: documents waiting on a client sign-off,
// renewals coming up, and issued invoices that are overdue.
workspace.get('/notifications', async (c) => {
  const db = c.get('db')
  const owner = c.get('user').sub
  const t = now()
  const today = new Date(t).toISOString().slice(0, 10)
  const gateKeys = await gateDocumentsFor(db)
  const gateCondition = gateKeys.length ? `AND d.kind IN (${gateKeys.map(() => '?').join(', ')})` : 'AND 0 = 1'
  const [signoffs, renewals, overdue] = await db.batch([
    db
      .prepare(
        `SELECT d.id, d.title, p.name AS project_name, d.updated_at
         FROM documents d JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
         WHERE d.owner_sub = ? AND d.status = 'in_review' AND p.status <> 'closed' ${gateCondition}
         ORDER BY d.updated_at DESC LIMIT 5`,
      )
      .bind(owner, ...gateKeys),
    db
      .prepare(
        `SELECT id, name, next_renewal FROM service_agreements
         WHERE owner_sub = ? AND status = 'active' AND next_renewal IS NOT NULL AND next_renewal <= ?
         ORDER BY next_renewal ASC LIMIT 5`,
      )
      .bind(owner, addDays(today, 30)),
    db
      .prepare(
        `SELECT id, invoice_number, client_name, due_date FROM invoices
         WHERE owner_sub = ? AND status = 'issued' AND due_date IS NOT NULL AND due_date < ?
         ORDER BY due_date ASC LIMIT 5`,
      )
      .bind(owner, today),
  ])

  const items: NotificationItem[] = [
    ...(signoffs.results as { id: string; title: string; project_name: string | null; updated_at: string | number }[]).map((row) => ({
      id: `signoff-${row.id}`,
      kind: 'signoff' as const,
      title: row.title,
      detail: `${row.project_name ?? 'Project'} is waiting for a client sign-off`,
      to: `/documents?doc=${row.id}`,
      at: Number(row.updated_at),
    })),
    ...(renewals.results as { id: string; name: string; next_renewal: string }[]).map((row) => ({
      id: `renewal-${row.id}`,
      kind: 'renewal' as const,
      title: row.name,
      detail: `Renews ${row.next_renewal}`,
      to: '/services',
      at: new Date(`${row.next_renewal}T00:00:00.000Z`).getTime(),
    })),
    ...(overdue.results as { id: string; invoice_number: string; client_name: string; due_date: string }[]).map((row) => ({
      id: `invoice-${row.id}`,
      kind: 'invoice' as const,
      title: `${row.invoice_number} · ${row.client_name}`,
      detail: `Overdue since ${row.due_date}`,
      to: '/time',
      at: new Date(`${row.due_date}T00:00:00.000Z`).getTime(),
    })),
  ]
  items.sort((a, b) => a.at - b.at)
  return privateJson(c, { items })
})

workspace.get('/backup-settings', async (c) => {
  const setting = await c.get('db').prepare(`SELECT value FROM app_settings WHERE key = 'backup_retention_days'`).first<{ value: string }>()
  return privateJson(c, { retentionDays: Number(setting?.value ?? 30) })
})

workspace.patch('/backup-settings', async (c) => {
  if (!canManageMembers(c.get('access'))) return c.json({ error: 'Only an owner or admin can change backup settings.' }, 403)
  const parsed = await readJson(c, backupRetentionSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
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
  // Which documents gate a phase is an admin's decision, so it is read from
  // the workspace setting instead of from the catalog's defaults.
  const gateKeys = await gateDocumentsFor(db)
  const gateCondition = gateKeys.length ? `AND d.kind IN (${gateKeys.map(() => '?').join(', ')})` : 'AND 0 = 1'

  const [active, atRisk, budget, openItems, doneSprint, pendingSignoff, openRisks, phases, velocity, budgetByProject, attention, milestoneSprints, milestoneProjects, recentDocs, risks, agreements, renewalsDue, paidInvoices] =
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
           WHERE d.owner_sub = ? AND d.status IN ('draft','in_review') AND p.status <> 'closed' ${gateCondition}`,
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
        .prepare(`SELECT id, name, currency, budget, spent, health FROM projects WHERE owner_sub = ? AND status <> 'closed' ORDER BY budget DESC LIMIT 6`)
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
      db.prepare(`SELECT kind, amount_cents, cycle FROM service_agreements WHERE owner_sub = ? AND status = 'active'`).bind(owner),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM service_agreements
           WHERE owner_sub = ? AND status = 'active' AND next_renewal IS NOT NULL AND next_renewal <= ?`,
        )
        .bind(owner, addDays(today, 30)),
      db
        .prepare(
          `SELECT to_char(to_timestamp((paid_at / 1000.0)::double precision), 'YYYY-MM') AS month, SUM(total_cents) AS total
           FROM invoices WHERE owner_sub = ? AND status = 'paid' AND paid_at IS NOT NULL AND paid_at >= ?
           GROUP BY 1 ORDER BY 1`,
        )
        .bind(owner, Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() - 5, 1)),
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
  const agreementRows = agreements.results as { kind: string; amount_cents: string | number; cycle: string }[]
  const mrr = agreementRows.reduce((sum, row) => sum + monthlyCents(Number(row.amount_cents), row.cycle), 0)
  const revenueRows = paidInvoices.results as { month: string; total: string | number }[]
  const revenue: { label: string; value: number }[] = []
  const nowDate = new Date(t)
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - offset, 1))
    const key = date.toISOString().slice(0, 7)
    revenue.push({
      label: date.toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
      value: Math.round(Number(revenueRows.find((row) => row.month === key)?.total ?? 0)),
    })
  }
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
    recurring: {
      mrr,
      arr: mrr * 12,
      activeSupport: agreementRows.filter((row) => row.kind === 'support').length,
      activeRenewals: agreementRows.filter((row) => row.kind === 'renewal').length,
      dueSoon: Number((renewalsDue.results[0] as { n: number }).n),
      revenue,
    },
    phases: PROJECT_PHASES.map((phase) => ({
      phase: phase.key,
      count: Number(phaseRows.find((r) => r.phase === phase.key)?.n ?? 0),
    })),
    velocity: (velocity.results as { name: string; completed_points: number }[])
      .slice()
      .reverse()
      .map((r) => ({ label: r.name.replace(/^Sprint\s*/i, 'S'), value: Number(r.completed_points) })),
    budgetByProject: (budgetByProject.results as { id: string; name: string; currency: string; budget: number; spent: number; health: 'green' }[]).map((r) => ({
      id: r.id,
      name: r.name,
      currency: r.currency ?? 'GHS',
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
