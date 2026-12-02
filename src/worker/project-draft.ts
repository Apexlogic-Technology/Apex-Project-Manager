import { draftContextFromRows } from './drafts'
import type { Database } from './env'

/** Loads a project and its current records, ready for the document drafter. */
export async function loadDraftContext(db: Database, owner: string, projectId: string) {
  const project = await db
    .prepare(
      `SELECT p.*, c.name AS client_name, c.industry AS client_industry, c.primary_contact AS client_contact, c.location AS client_location
       FROM projects p LEFT JOIN clients c ON c.id = p.client_id AND c.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? AND p.id = ?`,
    )
    .bind(owner, projectId)
    .first<Record<string, unknown>>()
  if (!project) return null
  const [sprintRows, itemRows, riskRows] = await db.batch([
    db
      .prepare(`SELECT name, goal, start_date, end_date, status, capacity, completed_points FROM sprints WHERE owner_sub = ? AND project_id = ? ORDER BY start_date`)
      .bind(owner, projectId),
    db.prepare(`SELECT title, type, priority, points, status FROM items WHERE owner_sub = ? AND project_id = ? ORDER BY position LIMIT 200`).bind(owner, projectId),
    db
      .prepare(`SELECT title, kind, likelihood, impact, status, owner, mitigation FROM risks WHERE owner_sub = ? AND project_id = ? ORDER BY likelihood * impact DESC LIMIT 50`)
      .bind(owner, projectId),
  ])
  return draftContextFromRows(
    project,
    sprintRows.results as Record<string, unknown>[],
    itemRows.results as Record<string, unknown>[],
    riskRows.results as Record<string, unknown>[],
  )
}
