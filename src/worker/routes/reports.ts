import { Hono } from 'hono'
import type { AppContext } from '../env'
import { privateJson } from '../auth'

export const reports = new Hono<AppContext>()

reports.get('/money', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub

  const projectRows = await db
    .prepare(
      `SELECT p.id, p.name, cl.name AS client_name, p.currency,
              p.budget, p.spent
       FROM projects p LEFT JOIN clients cl ON cl.id = p.client_id AND cl.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? ORDER BY p.name`,
    )
    .bind(ownerSub)
    .all()

  const timeAgg = await db
    .prepare(
      `SELECT project_id,
              COALESCE(SUM(CASE WHEN billable = 1 THEN minutes ELSE 0 END),0) AS billable_minutes,
              COALESCE(SUM(CASE WHEN billable = 1 THEN rate_cents * minutes ELSE 0 END),0) AS billable_value,
              COALESCE(SUM(CASE WHEN billable = 0 THEN minutes ELSE 0 END),0) AS nonbillable_minutes
       FROM time_entries WHERE owner_sub = ? AND status IN ('draft','submitted','approved')
       GROUP BY project_id`,
    )
    .bind(ownerSub)
    .all()

  const invoiceAgg = await db
    .prepare(
      `SELECT project_id,
              COALESCE(SUM(total_cents),0) AS billed_cents
       FROM invoices WHERE owner_sub = ? AND status IN ('issued','paid')
       GROUP BY project_id`,
    )
    .bind(ownerSub)
    .all()

  const collectedAgg = await db
    .prepare(
      `SELECT i.project_id, COALESCE(SUM(p.amount_cents),0) AS collected_cents
       FROM payments p JOIN invoices i ON i.id = p.invoice_id AND i.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? AND p.status = 'success'
       GROUP BY i.project_id`,
    )
    .bind(ownerSub)
    .all()

  const billedByProject = new Map<string, number>()
  for (const r of invoiceAgg.results as { project_id: string; billed_cents: number }[]) billedByProject.set(r.project_id, Number(r.billed_cents))
  const collectedByProject = new Map<string, number>()
  for (const r of collectedAgg.results as { project_id: string; collected_cents: number }[]) collectedByProject.set(r.project_id, Number(r.collected_cents))
  const timeByProject = new Map<string, { billableMinutes: number; billableValue: number }>()
  for (const r of timeAgg.results as { project_id: string; billable_minutes: number; billable_value: number }[]) timeByProject.set(r.project_id, { billableMinutes: Number(r.billable_minutes), billableValue: Number(r.billable_value) })

  const projects = (projectRows.results as { id: string; name: string; client_name: string | null; currency: string | null; budget: number; spent: number }[]).map((p) => {
    const t = timeByProject.get(p.id) ?? { billableMinutes: 0, billableValue: 0 }
    const billed = billedByProject.get(p.id) ?? 0
    const collected = collectedByProject.get(p.id) ?? 0
    // projects.budget/spent are stored as whole units (not cents) in this schema; convert to cents.
    const budgetCents = Number(p.budget) * 100
    const spentCents = Number(p.spent) * 100
    const costCents = spentCents
    const billableMinutes = t.billableMinutes
    const marginCents = billed - costCents
    const marginPercent = billed > 0 ? marginCents / billed : null
    const effectiveRateCents = billableMinutes > 0 ? Math.round(t.billableValue / billableMinutes) : null
    return {
      id: p.id,
      name: p.name,
      clientName: p.client_name,
      currency: p.currency ?? 'GHS',
      budgetCents,
      spentCents,
      billedCents: billed,
      collectedCents: collected,
      costCents,
      billableMinutes,
      marginCents,
      marginPercent,
      effectiveRateCents,
    }
  })

  // People: billable vs non-billable minutes and value
  const peopleAgg = await db
    .prepare(
      `SELECT t.account_sub, COALESCE(p.currency,'GHS') AS currency,
              COALESCE(SUM(CASE WHEN t.billable = 1 THEN t.minutes ELSE 0 END),0) AS billable_minutes,
              COALESCE(SUM(CASE WHEN t.billable = 1 THEN t.rate_cents * t.minutes ELSE 0 END),0) AS billable_value,
              COALESCE(SUM(CASE WHEN t.billable = 0 THEN t.minutes ELSE 0 END),0) AS nonbillable_minutes
       FROM time_entries t JOIN projects p ON p.id = t.project_id AND p.owner_sub = t.owner_sub
       WHERE t.owner_sub = ? AND t.status IN ('draft','submitted','approved')
       GROUP BY t.account_sub, p.currency`,
    )
    .bind(ownerSub)
    .all()

  const people = (peopleAgg.results as { account_sub: string; currency: string; billable_minutes: number; billable_value: number; nonbillable_minutes: number }[]).map((r) => {
    const bm = Number(r.billable_minutes)
    const nbm = Number(r.nonbillable_minutes)
    const total = bm + nbm
    return {
      accountSub: r.account_sub,
      name: r.account_sub,
      currency: r.currency ?? 'GHS',
      billableMinutes: bm,
      billableCents: Number(r.billable_value),
      nonBillableMinutes: nbm,
      billableShare: total > 0 ? bm / total : null,
    }
  })

  // Aging: issued invoices
  const issuedInvoices = await db
    .prepare(`SELECT total_cents, due_date, currency FROM invoices WHERE owner_sub = ? AND status = 'issued'`)
    .bind(ownerSub)
    .all()
  const now = Date.now()
  const day = 24 * 60 * 60 * 1000
  const agingByCurrency = new Map<string, { currency: string; currentCents: number; due30Cents: number; due60Cents: number; due90Cents: number; olderCents: number; outstandingCents: number; overdueCount: number }>()
  for (const r of issuedInvoices.results as { total_cents: number; due_date: string | null; currency: string }[]) {
    const currency = r.currency || 'GHS'
    const bucket = agingByCurrency.get(currency) ?? { currency, currentCents: 0, due30Cents: 0, due60Cents: 0, due90Cents: 0, olderCents: 0, outstandingCents: 0, overdueCount: 0 }
    const amount = Number(r.total_cents)
    const due = r.due_date ? Date.parse(r.due_date) : now
    const overdue = now - due
    if (overdue <= 0) bucket.currentCents += amount
    else {
      bucket.overdueCount++
      if (overdue <= 30 * day) bucket.due30Cents += amount
      else if (overdue <= 60 * day) bucket.due60Cents += amount
      else if (overdue <= 90 * day) bucket.due90Cents += amount
      else bucket.olderCents += amount
    }
    bucket.outstandingCents += amount
    agingByCurrency.set(currency, bucket)
  }

  return privateJson(c, {
    projects,
    people,
    aging: [...agingByCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
  })
})