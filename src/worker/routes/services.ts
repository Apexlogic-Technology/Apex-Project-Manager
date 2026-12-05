import { Hono } from 'hono'

import { appOrigin, privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext, Database } from '../env'
import {
  DELIVERABLE_CATEGORIES,
  DELIVERABLE_STATUSES,
  type DeliverableCategory,
  type DeliverableStatus,
  type ServiceAgreement,
  type ServiceCycle,
  type ServiceDeliverable,
  type ServiceKind,
  type ServiceStatus,
} from '../../shared/types'
import { createPlan, initializeTransaction, PaymentError } from '../payments'
import { addMonths, serviceView } from '../recurrence'
import { ensureRenewalInvoice } from '../renewals'
import { storedPaystack } from '../settings'
import { deliverableCreateSchema, deliverablePatchSchema, serviceInputSchema } from '../../shared/validation'
import { readJson } from '../request-validation'

// The services register: maintenance and support retainers, and renewals such
// as domains, servers and hosting. These are recurring commitments, not
// projects, so they are kept and billed on their own cycle.

export const services = new Hono<AppContext>()

const KINDS = new Set<ServiceKind>(['support', 'renewal', 'marketing', 'maintenance'])
const CATEGORIES = new Set<DeliverableCategory>(DELIVERABLE_CATEGORIES.map((entry) => entry.key))
const DELIVERABLE_STATUS = new Set<DeliverableStatus>(DELIVERABLE_STATUSES.map((entry) => entry.key))
const CYCLES = new Set<ServiceCycle>(['monthly', 'quarterly', 'yearly'])
const STATUSES = new Set<ServiceStatus>(['active', 'paused', 'cancelled'])
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_CENTS = 100_000_000_00

const CYCLE_MONTHS: Record<ServiceCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 }

const validDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const optionalDate = (value: unknown): string | null =>
  value === undefined || value === null || value === '' ? null : validDate(value) ? value : null

const optionalText = (value: unknown, max: number): string | null =>
  typeof value === 'string' ? value.trim().slice(0, max) || null : null

const SELECT = `
  SELECT s.*, cl.name AS client_name
  FROM service_agreements s
  LEFT JOIN clients cl ON cl.id = s.client_id AND cl.owner_sub = s.owner_sub`

const view = (row: Record<string, unknown>): ServiceAgreement => serviceView(row)

const deliverableView = (row: Record<string, unknown>): ServiceDeliverable => ({
  id: row.id as string,
  serviceId: row.service_id as string,
  category: row.category as DeliverableCategory,
  title: row.title as string,
  status: row.status as DeliverableStatus,
  dueDate: (row.due_date as string | null) ?? null,
  completedAt: row.completed_at === null || row.completed_at === undefined ? null : Number(row.completed_at),
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
})

async function deliverablesFor(db: Database, ownerSub: string): Promise<Map<string, ServiceDeliverable[]>> {
  const rows = await db
    .prepare(`SELECT * FROM service_deliverables WHERE owner_sub = ? ORDER BY due_date IS NULL, due_date, created_at`)
    .bind(ownerSub)
    .all<Record<string, unknown>>()
  const grouped = new Map<string, ServiceDeliverable[]>()
  for (const row of rows.results.map(deliverableView)) {
    const list = grouped.get(row.serviceId) ?? []
    list.push(row)
    grouped.set(row.serviceId, list)
  }
  return grouped
}

services.get('/', async (c) => {
  const ownerSub = c.get('access').ownerSub
  const kind = c.req.query('kind')
  const status = c.req.query('status')
  const where = ['s.owner_sub = ?']
  const params: unknown[] = [ownerSub]
  if (kind && KINDS.has(kind as ServiceKind)) {
    where.push('s.kind = ?')
    params.push(kind)
  }
  if (status && STATUSES.has(status as ServiceStatus)) {
    where.push('s.status = ?')
    params.push(status)
  }
  const rows = await c
    .get('db')
    .prepare(
      `${SELECT} WHERE ${where.join(' AND ')}
       ORDER BY s.status = 'cancelled', s.next_renewal IS NULL, s.next_renewal, s.name`,
    )
    .bind(...params)
    .all<Record<string, unknown>>()
  const deliverables = await deliverablesFor(c.get('db'), ownerSub)
  return privateJson(c, {
    items: rows.results.map((row) => ({ ...view(row), deliverables: deliverables.get(row.id as string) ?? [] })),
  })
})

// Deliverables are what the client receives for a marketing, maintenance or
// support retainer each cycle. They are checked off here and visible to the
// client in the portal, so maintenance work is tracked as delivered.
services.post('/:id/deliverables', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const serviceId = c.req.param('id')
  const parsed = await readJson(c, deliverableCreateSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const service = await db.prepare(`SELECT id FROM service_agreements WHERE owner_sub = ? AND id = ?`).bind(ownerSub, serviceId).first()
  if (!service) return c.json({ error: 'Agreement not found.' }, 404)
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 160) : ''
  if (!title) return c.json({ error: 'Give this deliverable a title.' }, 400)
  const dueDate = optionalDate(input.dueDate)
  if (input.dueDate && !dueDate) return c.json({ error: 'Enter a valid due date.' }, 400)
  const deliverableId = id()
  const timestamp = now()
  await db
    .prepare(
      `INSERT INTO service_deliverables (id, owner_sub, service_id, category, title, status, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'planned', ?, ?, ?)`,
    )
    .bind(
      deliverableId,
      ownerSub,
      serviceId,
      CATEGORIES.has((input.category ?? '') as DeliverableCategory) ? input.category : 'maintenance',
      title,
      dueDate,
      timestamp,
      timestamp,
    )
    .run()
  const row = await db
    .prepare(`SELECT * FROM service_deliverables WHERE owner_sub = ? AND id = ?`)
    .bind(ownerSub, deliverableId)
    .first<Record<string, unknown>>()
  return privateJson(c, { deliverable: deliverableView(row as Record<string, unknown>) }, 201)
})

services.patch('/:id/deliverables/:deliverableId', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const parsed = await readJson(c, deliverablePatchSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const deliverableId = c.req.param('deliverableId')
  const existing = await db
    .prepare(`SELECT * FROM service_deliverables WHERE owner_sub = ? AND id = ? AND service_id = ?`)
    .bind(ownerSub, deliverableId, c.req.param('id'))
    .first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Deliverable not found.' }, 404)
  const status = input.status && DELIVERABLE_STATUS.has(input.status as DeliverableStatus) ? (input.status as DeliverableStatus) : (existing.status as DeliverableStatus)
  await db
    .prepare(
      `UPDATE service_deliverables SET title = ?, category = ?, status = ?, due_date = ?, completed_at = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      typeof input.title === 'string' ? input.title.trim().slice(0, 160) || (existing.title as string) : (existing.title as string),
      input.category && CATEGORIES.has(input.category as DeliverableCategory) ? input.category : (existing.category as string),
      status,
      input.dueDate === undefined ? ((existing.due_date as string | null) ?? null) : optionalDate(input.dueDate),
      status === 'done' ? ((existing.completed_at as number | null) ?? now()) : null,
      now(),
      ownerSub,
      deliverableId,
    )
    .run()
  const row = await db.prepare(`SELECT * FROM service_deliverables WHERE owner_sub = ? AND id = ?`).bind(ownerSub, deliverableId).first<Record<string, unknown>>()
  return privateJson(c, { deliverable: deliverableView(row as Record<string, unknown>) })
})

services.delete('/:id/deliverables/:deliverableId', async (c) => {
  await c
    .get('db')
    .prepare(`DELETE FROM service_deliverables WHERE owner_sub = ? AND id = ? AND service_id = ?`)
    .bind(c.get('access').ownerSub, c.req.param('deliverableId'), c.req.param('id'))
    .run()
  return privateJson(c, { ok: true })
})

// Sets up a Paystack plan so a saved card renews the agreement automatically.
// The first charge happens on the authorization page; later cycles are charged by
// Paystack and settled by the webhook as ordinary renewal invoices.
services.post('/:id/subscribe', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const serviceId = c.req.param('id')
  const row = await db
    .prepare(
      `SELECT s.*, cl.name AS client_name, cl.email AS client_email
       FROM service_agreements s LEFT JOIN clients cl ON cl.id = s.client_id AND cl.owner_sub = s.owner_sub
       WHERE s.owner_sub = ? AND s.id = ?`,
    )
    .bind(ownerSub, serviceId)
    .first<Record<string, unknown>>()
  if (!row) return c.json({ error: 'Agreement not found.' }, 404)
  const service = view(row)
  if (service.status !== 'active') return c.json({ error: 'Only an active agreement can auto-charge.' }, 409)
  if (service.cycle !== 'monthly' && service.cycle !== 'yearly') {
    return c.json({ error: 'Paystack plans renew monthly or yearly. Change this agreement\'s cycle first.' }, 400)
  }
  if (!service.clientId) return c.json({ error: 'Link this agreement to a client before setting up auto-charge.' }, 400)
  const email = (row.client_email as string | null) ?? null
  if (!email || !email.includes('@')) return c.json({ error: 'Add an email address to the client before setting up auto-charge.' }, 400)
  const amount = Math.round(service.amountCents)
  if (!Number.isSafeInteger(amount) || amount < 100) return c.json({ error: 'Paystack needs an amount of at least GH₵1.00.' }, 400)
  const config = await storedPaystack(db, c.env)
  if (!config) return c.json({ error: 'Paystack is not set up. Add the secret key in Settings → Payments.' }, 503)

  try {
    let planCode = (row.plan_code as string | null) ?? null
    if (!planCode) {
      const created = await createPlan(config, {
        name: `${service.name} (${service.cycle})`,
        amount,
        interval: service.cycle === 'yearly' ? 'annually' : 'monthly',
        currency: service.currency,
      })
      planCode = created.plan_code
      await db.prepare(`UPDATE service_agreements SET plan_code = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(planCode, now(), ownerSub, serviceId).run()
    }
    const reference = `SUB-${id().replace(/-/g, '').slice(0, 12).toUpperCase()}`
    const started = await initializeTransaction(config, {
      email,
      amount,
      reference,
      currency: service.currency,
      // Paystack settles recurring charges by webhook; the client returns to
      // the portal invoices page where the settled invoice appears.
      callbackUrl: `${appOrigin(c.env, c.req.raw)}/invoices`,
      metadata: { service_id: serviceId },
      plan: planCode,
    })
    const { notifySubscriptionInvite } = await import('../notify')
    const sent = await notifySubscriptionInvite(c.env, db, service, email, started.authorization_url)
    return privateJson(c, { sent, authorizationUrl: started.authorization_url })
  } catch (error) {
    const status = error instanceof PaymentError ? error.status : 502
    return c.json({ error: error instanceof Error ? error.message : 'Could not set up auto-charge.' }, status as never)
  }
})

services.post('/', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const parsed = await readJson(c, serviceInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 160) : ''
  if (!name) return c.json({ error: 'Give this agreement a name.' }, 400)
  if (!Number.isSafeInteger(input.amountCents) || Number(input.amountCents) < 0 || Number(input.amountCents) > MAX_CENTS) {
    return c.json({ error: 'Enter a valid amount.' }, 400)
  }
  const currency = input.currency === 'USD' ? 'USD' : 'GHS'
  const startDate = optionalDate(input.startDate)
  const nextRenewal = optionalDate(input.nextRenewal)
  if (input.startDate && !startDate) return c.json({ error: 'Enter a valid start date.' }, 400)
  if (input.nextRenewal && !nextRenewal) return c.json({ error: 'Enter a valid renewal date.' }, 400)
  let clientId = typeof input.clientId === 'string' && input.clientId ? input.clientId : null
  if (clientId) {
    const client = await db.prepare(`SELECT id FROM clients WHERE owner_sub = ? AND id = ?`).bind(ownerSub, clientId).first()
    if (!client) return c.json({ error: 'Client not found.' }, 404)
  } else {
    clientId = null
  }
  const serviceId = id()
  const timestamp = now()
  await db
    .prepare(
      `INSERT INTO service_agreements
         (id, owner_sub, client_id, kind, name, provider, amount_cents, currency, cycle, start_date, next_renewal, status, auto_renew, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      serviceId,
      ownerSub,
      clientId,
      KINDS.has(input.kind as ServiceKind) ? input.kind : 'support',
      name,
      optionalText(input.provider, 160),
      Number(input.amountCents),
      currency,
      CYCLES.has(input.cycle as ServiceCycle) ? input.cycle : 'monthly',
      startDate,
      nextRenewal,
      STATUSES.has(input.status as ServiceStatus) ? input.status : 'active',
      input.autoRenew === true,
      optionalText(input.notes, 2000),
      timestamp,
      timestamp,
    )
    .run()
  const row = await db.prepare(`${SELECT} WHERE s.owner_sub = ? AND s.id = ?`).bind(ownerSub, serviceId).first<Record<string, unknown>>()
  if (!row) throw new Error('Agreement was saved but could not be reloaded.')
  return privateJson(c, { service: view(row) }, 201)
})

services.patch('/:id', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const serviceId = c.req.param('id')
  const parsed = await readJson(c, serviceInputSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const existing = await db
    .prepare(`SELECT * FROM service_agreements WHERE owner_sub = ? AND id = ?`)
    .bind(ownerSub, serviceId)
    .first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Agreement not found.' }, 404)

  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 160) || (existing.name as string) : (existing.name as string)
  const amountCents = input.amountCents === undefined ? Number(existing.amount_cents) : Number(input.amountCents)
  if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > MAX_CENTS) {
    return c.json({ error: 'Enter a valid amount.' }, 400)
  }
  const startDate = input.startDate === undefined ? ((existing.start_date as string | null) ?? null) : optionalDate(input.startDate)
  const nextRenewal = input.nextRenewal === undefined ? ((existing.next_renewal as string | null) ?? null) : optionalDate(input.nextRenewal)
  if (startDate === null && input.startDate) return c.json({ error: 'Enter a valid start date.' }, 400)
  if (nextRenewal === null && input.nextRenewal) return c.json({ error: 'Enter a valid renewal date.' }, 400)

  let clientId = (existing.client_id as string | null) ?? null
  if (input.clientId !== undefined) {
    clientId = typeof input.clientId === 'string' && input.clientId ? input.clientId : null
    if (clientId) {
      const client = await db.prepare(`SELECT id FROM clients WHERE owner_sub = ? AND id = ?`).bind(ownerSub, clientId).first()
      if (!client) return c.json({ error: 'Client not found.' }, 404)
    }
  }

  await db
    .prepare(
      `UPDATE service_agreements
       SET client_id = ?, kind = ?, name = ?, provider = ?, amount_cents = ?, currency = ?, cycle = ?, start_date = ?, next_renewal = ?, status = ?, auto_renew = ?, notes = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ?`,
    )
    .bind(
      clientId,
      input.kind && KINDS.has(input.kind as ServiceKind) ? input.kind : (existing.kind as string),
      name,
      input.provider === undefined ? ((existing.provider as string | null) ?? null) : optionalText(input.provider, 160),
      amountCents,
      input.currency === undefined ? ((existing.currency as string) ?? 'GHS') : input.currency === 'USD' ? 'USD' : 'GHS',
      input.cycle && CYCLES.has(input.cycle as ServiceCycle) ? input.cycle : (existing.cycle as string),
      startDate,
      nextRenewal,
      input.status && STATUSES.has(input.status as ServiceStatus) ? input.status : (existing.status as string),
      input.autoRenew === undefined ? Boolean(existing.auto_renew) : input.autoRenew === true,
      input.notes === undefined ? ((existing.notes as string | null) ?? null) : optionalText(input.notes, 2000),
      now(),
      ownerSub,
      serviceId,
    )
    .run()
  const row = await db.prepare(`${SELECT} WHERE s.owner_sub = ? AND s.id = ?`).bind(ownerSub, serviceId).first<Record<string, unknown>>()
  return privateJson(c, { service: view(row as Record<string, unknown>) })
})

// Records a renewal: the next renewal date moves on by one billing cycle.
services.post('/:id/renew', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const serviceId = c.req.param('id')
  const existing = await db
    .prepare(`SELECT * FROM service_agreements WHERE owner_sub = ? AND id = ?`)
    .bind(ownerSub, serviceId)
    .first<Record<string, unknown>>()
  if (!existing) return c.json({ error: 'Agreement not found.' }, 404)
  const cycle = existing.cycle as ServiceCycle
  const today = new Date().toISOString().slice(0, 10)
  const base = validDate(existing.next_renewal) && (existing.next_renewal as string) > today ? (existing.next_renewal as string) : today
  await db
    .prepare(`UPDATE service_agreements SET next_renewal = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
    .bind(addMonths(base, CYCLE_MONTHS[cycle] ?? 1), now(), ownerSub, serviceId)
    .run()
  const row = await db.prepare(`${SELECT} WHERE s.owner_sub = ? AND s.id = ?`).bind(ownerSub, serviceId).first<Record<string, unknown>>()
  return privateJson(c, { service: view(row as Record<string, unknown>) })
})

// Issues the invoice for one renewal cycle, so the agreement can be paid from
// the client portal like any other invoice. Safe to call twice for one cycle.
services.post('/:id/invoice', async (c) => {
  const invoice = await ensureRenewalInvoice(c.get('db'), c.get('access').ownerSub, c.req.param('id'))
  if (!invoice) {
    return c.json({ error: 'Only an active agreement linked to a client with an amount of at least 1.00 can be invoiced.' }, 409)
  }
  return privateJson(c, { invoice }, invoice.created ? 201 : 200)
})

services.delete('/:id', async (c) => {
  await c
    .get('db')
    .prepare(`DELETE FROM service_agreements WHERE owner_sub = ? AND id = ?`)
    .bind(c.get('access').ownerSub, c.req.param('id'))
    .run()
  return privateJson(c, { ok: true })
})
