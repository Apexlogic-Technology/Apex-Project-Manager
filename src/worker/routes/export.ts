import { Hono } from 'hono'

import {
  DOCUMENT_SELECT,
  ITEM_SELECT,
  MEETING_SELECT,
  PROJECT_SELECT,
  RISK_SELECT,
  SPRINT_SELECT,
  mapAttachment,
  mapClient,
  mapDocument,
  mapItem,
  mapMeeting,
  mapProject,
  mapRisk,
  mapSprint,
  now,
} from '../db'
import type { AppContext, Database } from '../env'

// Data portability: a full workspace bundle, one project bundle, and CSV
// extracts of the registers clients and auditors ask for.
export const exportRoutes = new Hono<AppContext>()

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(columns: { key: string; header: string }[], rows: Record<string, unknown>[]): string {
  const head = columns.map((column) => csvCell(column.header)).join(',')
  const body = rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(',')).join('\n')
  return `${head}\n${body}${rows.length ? '\n' : ''}`
}

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'delivery-studio'

const stamp = () => new Date(now()).toISOString().slice(0, 10)

function attachment(c: { header: (name: string, value: string) => void }, filename: string, type: string) {
  c.header('Content-Type', type)
  c.header('Content-Disposition', `attachment; filename="${filename}"`)
  c.header('Cache-Control', 'private, no-store')
}

exportRoutes.get('/workspace', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const [workspace, clients, projects, sprints, items, documents, risks, meetings, attachments, members] = await db.batch([
    db.prepare(`SELECT name, created_at FROM workspaces WHERE owner_sub = ?`).bind(owner),
    db.prepare(`SELECT * FROM clients WHERE owner_sub = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT * FROM projects WHERE owner_sub = ? ORDER BY name`).bind(owner),
    db.prepare(`SELECT * FROM sprints WHERE owner_sub = ? ORDER BY start_date`).bind(owner),
    db.prepare(`SELECT * FROM items WHERE owner_sub = ? ORDER BY project_id, position`).bind(owner),
    db.prepare(`SELECT * FROM documents WHERE owner_sub = ? ORDER BY project_id, phase`).bind(owner),
    db.prepare(`SELECT * FROM risks WHERE owner_sub = ? ORDER BY project_id`).bind(owner),
    db.prepare(`SELECT * FROM meetings WHERE owner_sub = ? ORDER BY held_at DESC`).bind(owner),
    db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? ORDER BY created_at DESC`).bind(owner),
    db.prepare(`SELECT email, name, role, client_id, status FROM members WHERE owner_sub = ? ORDER BY created_at`).bind(owner),
  ])
  const bundle = {
    format: 'delivery-studio/workspace',
    version: 1,
    exportedAt: new Date(now()).toISOString(),
    workspace: workspace.results[0] ?? null,
    clients: (clients.results as Record<string, unknown>[]).map(mapClient),
    projects: (projects.results as Record<string, unknown>[]).map(mapProject),
    sprints: (sprints.results as Record<string, unknown>[]).map(mapSprint),
    items: (items.results as Record<string, unknown>[]).map(mapItem),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
    meetings: (meetings.results as Record<string, unknown>[]).map(mapMeeting),
    attachments: (attachments.results as Record<string, unknown>[]).map(mapAttachment),
    members: members.results,
  }
  attachment(c, `delivery-studio-${stamp()}.json`, 'application/json; charset=utf-8')
  return c.body(JSON.stringify(bundle, null, 2))
})

exportRoutes.get('/projects/:id', async (c) => {
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  const projectId = c.req.param('id')
  const [project, sprints, documents, items, risks, meetings, attachments] = await db.batch([
    db.prepare(`${PROJECT_SELECT} WHERE p.owner_sub = ? AND p.id = ?`).bind(owner, projectId),
    db.prepare(`${SPRINT_SELECT} WHERE s.owner_sub = ? AND s.project_id = ? ORDER BY s.start_date`).bind(owner, projectId),
    db.prepare(`${DOCUMENT_SELECT} WHERE d.owner_sub = ? AND d.project_id = ? ORDER BY d.phase`).bind(owner, projectId),
    db.prepare(`${ITEM_SELECT} WHERE i.owner_sub = ? AND i.project_id = ? ORDER BY i.position`).bind(owner, projectId),
    db.prepare(`${RISK_SELECT} WHERE r.owner_sub = ? AND r.project_id = ?`).bind(owner, projectId),
    db.prepare(`${MEETING_SELECT} WHERE m.owner_sub = ? AND m.project_id = ? ORDER BY m.held_at DESC`).bind(owner, projectId),
    db.prepare(`SELECT * FROM attachments WHERE owner_sub = ? AND project_id = ?`).bind(owner, projectId),
  ])
  const row = project.results[0]
  if (!row) return c.json({ error: 'Not found.' }, 404)
  const mapped = mapProject(row as Record<string, unknown>)
  const bundle = {
    format: 'delivery-studio/project',
    version: 1,
    exportedAt: new Date(now()).toISOString(),
    project: mapped,
    sprints: (sprints.results as Record<string, unknown>[]).map(mapSprint),
    documents: (documents.results as Record<string, unknown>[]).map(mapDocument),
    items: (items.results as Record<string, unknown>[]).map(mapItem),
    risks: (risks.results as Record<string, unknown>[]).map(mapRisk),
    meetings: (meetings.results as Record<string, unknown>[]).map(mapMeeting),
    attachments: (attachments.results as Record<string, unknown>[]).map(mapAttachment),
  }
  attachment(c, `${slug(mapped.code || mapped.name)}-${stamp()}.json`, 'application/json; charset=utf-8')
  return c.body(JSON.stringify(bundle, null, 2))
})

const TABLES = {
  items: {
    label: 'backlog',
    columns: [
      { key: 'project', header: 'Project' },
      { key: 'type', header: 'Type' },
      { key: 'title', header: 'Title' },
      { key: 'status', header: 'Status' },
      { key: 'priority', header: 'Priority' },
      { key: 'points', header: 'Points' },
      { key: 'sprint', header: 'Sprint' },
      { key: 'assignee', header: 'Assignee' },
    ],
    query: (db: Database, owner: string) =>
      db
        .prepare(
          `SELECT p.name AS project, i.type, i.title, i.status, i.priority, i.points, s.name AS sprint, i.assignee
           FROM items i LEFT JOIN projects p ON p.id = i.project_id AND p.owner_sub = i.owner_sub
           LEFT JOIN sprints s ON s.id = i.sprint_id AND s.owner_sub = i.owner_sub
           WHERE i.owner_sub = ? ORDER BY p.name, i.position`,
        )
        .bind(owner)
        .all(),
  },
  documents: {
    label: 'documents',
    columns: [
      { key: 'project', header: 'Project' },
      { key: 'title', header: 'Document' },
      { key: 'kind', header: 'Kind' },
      { key: 'phase', header: 'Phase' },
      { key: 'status', header: 'Status' },
      { key: 'owner', header: 'Owner' },
      { key: 'signed', header: 'Signed off' },
    ],
    query: (db: Database, owner: string) =>
      db
        .prepare(
          `SELECT p.name AS project, d.title, d.kind, d.phase, d.status, d.owner, d.signed_off_at AS signed
           FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
           WHERE d.owner_sub = ? ORDER BY p.name, d.phase`,
        )
        .bind(owner)
        .all(),
  },
  risks: {
    label: 'risks',
    columns: [
      { key: 'project', header: 'Project' },
      { key: 'kind', header: 'Kind' },
      { key: 'title', header: 'Title' },
      { key: 'likelihood', header: 'Likelihood' },
      { key: 'impact', header: 'Impact' },
      { key: 'status', header: 'Status' },
      { key: 'owner', header: 'Owner' },
      { key: 'mitigation', header: 'Mitigation' },
    ],
    query: (db: Database, owner: string) =>
      db
        .prepare(
          `SELECT p.name AS project, r.kind, r.title, r.likelihood, r.impact, r.status, r.owner, r.mitigation
           FROM risks r LEFT JOIN projects p ON p.id = r.project_id AND p.owner_sub = r.owner_sub
           WHERE r.owner_sub = ? ORDER BY (r.likelihood * r.impact) DESC`,
        )
        .bind(owner)
        .all(),
  },
  clients: {
    label: 'clients',
    columns: [
      { key: 'name', header: 'Client' },
      { key: 'industry', header: 'Industry' },
      { key: 'status', header: 'Status' },
      { key: 'primary_contact', header: 'Primary contact' },
      { key: 'email', header: 'Email' },
    ],
    query: (db: Database, owner: string) =>
      db.prepare(`SELECT name, industry, status, primary_contact, email FROM clients WHERE owner_sub = ? ORDER BY name`).bind(owner).all(),
  },
  projects: {
    label: 'projects',
    columns: [
      { key: 'code', header: 'Code' },
      { key: 'name', header: 'Project' },
      { key: 'client', header: 'Client' },
      { key: 'phase', header: 'Phase' },
      { key: 'status', header: 'Status' },
      { key: 'health', header: 'Health' },
      { key: 'budget', header: 'Budget' },
      { key: 'spent', header: 'Spent' },
      { key: 'target_date', header: 'Target date' },
    ],
    query: (db: Database, owner: string) =>
      db
        .prepare(
          `SELECT p.code, p.name, c.name AS client, p.phase, p.status, p.health, p.budget, p.spent, p.target_date
           FROM projects p LEFT JOIN clients c ON c.id = p.client_id AND c.owner_sub = p.owner_sub
           WHERE p.owner_sub = ? ORDER BY p.name`,
        )
        .bind(owner)
        .all(),
  },
} as const

exportRoutes.get('/:table{.+\\.csv}', async (c) => {
  const file = c.req.param('table')
  const table = file.replace(/\.csv$/, '')
  const spec = TABLES[table as keyof typeof TABLES]
  if (!spec) return c.json({ error: 'Unknown export.' }, 404)
  const rows = await spec.query(c.get('db'), c.get('access').ownerSub)
  const csv = toCsv([...spec.columns], rows.results as Record<string, unknown>[])
  attachment(c, `delivery-studio-${spec.label}-${stamp()}.csv`, 'text/csv; charset=utf-8')
  return c.body(csv)
})
