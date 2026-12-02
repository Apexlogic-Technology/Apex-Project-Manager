import { INVOICE_CURRENCY } from '../shared/types'
import { id as newId, now } from './db'
import type { Database } from './env'
import { addDays } from './recurrence'

// A renewal is billed as an ordinary invoice linked to its agreement. The
// client pays it through the same Paystack checkout as any other invoice, and
// settlement moves the agreement's next renewal forward.

export interface RenewalInvoice {
  /** Empty when the agreement cannot be invoiced (paused, no amount). */
  id: string
  invoiceNumber: string
  created: boolean
  serviceName: string
  clientId: string | null
  email: string | null
  totalCents: number
  currency: string
  nextRenewal: string | null
  cycle: string
}

interface ServiceRow {
  id: string
  name: string
  kind: string
  status: string
  amount_cents: string | number
  cycle: string
  client_id: string | null
  client_name: string | null
  client_email: string | null
  next_renewal: string | null
}

const FAILED = 'This agreement cannot be invoiced. Check that it is active, linked to a client and has an amount of at least GH₵1.00.'

const KIND_LABELS: Record<string, string> = {
  renewal: 'Renewal',
  support: 'Support',
  marketing: 'Marketing',
  maintenance: 'Maintenance',
}

/**
 * Issues a renewal invoice for one agreement unless one is already waiting. The
 * current billing cycle is only invoiced once, so this is safe to call twice.
 */
export async function ensureRenewalInvoice(db: Database, ownerSub: string, serviceId: string): Promise<RenewalInvoice | null> {
  const service = await db
    .prepare(
      `SELECT s.*, cl.name AS client_name, cl.email AS client_email
       FROM service_agreements s
       LEFT JOIN clients cl ON cl.id = s.client_id AND cl.owner_sub = s.owner_sub
       WHERE s.owner_sub = ? AND s.id = ?`,
    )
    .bind(ownerSub, serviceId)
    .first<ServiceRow>()
  if (!service || service.status !== 'active') return null

  const base: RenewalInvoice = {
    id: '',
    invoiceNumber: '',
    created: false,
    serviceName: service.name,
    clientId: service.client_id,
    email: service.client_email,
    totalCents: Number(service.amount_cents),
    currency: INVOICE_CURRENCY,
    nextRenewal: service.next_renewal,
    cycle: service.cycle,
  }

  const outstanding = await db
    .prepare(
      `SELECT id, invoice_number FROM invoices
       WHERE owner_sub = ? AND service_id = ? AND status IN ('draft','issued')
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(ownerSub, serviceId)
    .first<{ id: string; invoice_number: string }>()
  if (outstanding) return { ...base, id: outstanding.id, invoiceNumber: outstanding.invoice_number }

  if (!service.client_id || Number(service.amount_cents) < 100) return null

  const counter = await db
    .prepare(
      `INSERT INTO invoice_counters (owner_sub, next_number) VALUES (?, 2)
       ON CONFLICT (owner_sub) DO UPDATE SET next_number = invoice_counters.next_number + 1
       RETURNING next_number - 1 AS number`,
    )
    .bind(ownerSub)
    .first<{ number: string | number }>()
  if (!counter) throw new Error(FAILED)

  const invoiceId = newId()
  const timestamp = now()
  const issueDate = new Date(timestamp).toISOString().slice(0, 10)
  const dueDate = addDays(issueDate, 14)
  const invoiceNumber = `INV-${issueDate.slice(0, 4)}-${String(counter.number).padStart(5, '0')}`
  const amount = Number(service.amount_cents)
  const description = `${service.name} — ${service.cycle} renewal`

  await db.batch([
    db
      .prepare(
        `INSERT INTO invoices
           (id, owner_sub, client_id, project_id, service_id, invoice_number, client_name, project_name, currency, status, issue_date, due_date, tax_rate_bps, subtotal_cents, tax_cents, total_cents, notes, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'issued', ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
      )
      .bind(
        invoiceId,
        ownerSub,
        service.client_id,
        serviceId,
        invoiceNumber,
        service.client_name ?? 'Client',
        service.name,
        INVOICE_CURRENCY,
        issueDate,
        dueDate,
        amount,
        amount,
        `${KIND_LABELS[service.kind] ?? 'Service'} agreement: ${service.name}`,
        timestamp,
        timestamp,
      ),
    db
      .prepare(`INSERT INTO invoice_lines (id, owner_sub, invoice_id, time_entry_id, description, minutes, rate_cents, amount_cents) VALUES (?, ?, ?, NULL, ?, 0, 0, ?)`)
      .bind(newId(), ownerSub, invoiceId, description, amount),
  ])

  return { ...base, id: invoiceId, invoiceNumber, created: true }
}
