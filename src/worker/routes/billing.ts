import { Hono } from 'hono'

import { appOrigin, privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext } from '../env'
import { INVOICE_SELECT, invoiceView, receiptHtml, type InvoiceRow } from '../invoice'
import { notifyInvoiceReminder, notifyPaymentReceipt } from '../notify'
import { PaymentError, startInvoicePayment } from '../payments'

type TimeEntryRow = {
  id: string
  project_id: string
  project_name: string
  account_sub: string
  user_name: string
  work_date: string
  minutes: number
  description: string
  billable: boolean
  rate_cents: string | number
  invoice_id: string | null
  status: string
  submitted_at: string | number | null
  reviewed_at: string | number | null
  created_at: string | number
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const validDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const entryView = (row: TimeEntryRow) => ({
  id: row.id,
  projectId: row.project_id,
  projectName: row.project_name,
  accountSub: row.account_sub,
  userName: row.user_name,
  workDate: row.work_date,
  minutes: Number(row.minutes),
  description: row.description,
  billable: Boolean(row.billable),
  rateCents: Number(row.rate_cents),
  invoiceId: row.invoice_id,
  status: row.status,
  submittedAt: row.submitted_at === null ? null : Number(row.submitted_at),
  reviewedAt: row.reviewed_at === null ? null : Number(row.reviewed_at),
  createdAt: Number(row.created_at),
})

const lineView = (row: Record<string, unknown>) => ({
  id: row.id as string,
  timeEntryId: row.time_entry_id as string | null,
  description: row.description as string,
  minutes: Number(row.minutes),
  rateCents: Number(row.rate_cents),
  amountCents: Number(row.amount_cents),
})

function html(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

function amount(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
}

export const billing = new Hono<AppContext>()

billing.get('/time', async (c) => {
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.query('projectId')
  const includeBilled = c.req.query('includeBilled') === 'true'
  const where = ['t.owner_sub = ?']
  const params: unknown[] = [ownerSub]
  if (projectId) {
    where.push('t.project_id = ?')
    params.push(projectId)
  }
  if (!includeBilled) where.push('t.invoice_id IS NULL')
  const rows = await c
    .get('db')
    .prepare(
      `SELECT t.*, p.name AS project_name FROM time_entries t
       JOIN projects p ON p.id = t.project_id AND p.owner_sub = t.owner_sub
       WHERE ${where.join(' AND ')} ORDER BY t.work_date DESC, t.created_at DESC LIMIT 500`,
    )
    .bind(...params)
    .all<TimeEntryRow>()
  return privateJson(c, { items: rows.results.map(entryView) })
})

billing.post('/time', async (c) => {
  const input = await c.req.json<{
    projectId?: unknown
    workDate?: unknown
    minutes?: unknown
    description?: unknown
    billable?: unknown
    rateCents?: unknown
  }>()
  if (typeof input.projectId !== 'string' || !UUID_PATTERN.test(input.projectId)) return c.json({ error: 'Choose a project.' }, 400)
  if (!validDate(input.workDate)) return c.json({ error: 'Enter a valid work date.' }, 400)
  if (!Number.isInteger(input.minutes) || Number(input.minutes) < 1 || Number(input.minutes) > 1440) {
    return c.json({ error: 'Time must be between 1 and 1440 minutes.' }, 400)
  }
  if (!Number.isSafeInteger(input.rateCents) || Number(input.rateCents) < 0 || Number(input.rateCents) > 100_000_000) {
    return c.json({ error: 'Enter a valid hourly rate in cents.' }, 400)
  }
  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 300) : ''
  if (!description) return c.json({ error: 'A description is required.' }, 400)
  if (typeof input.billable !== 'boolean') return c.json({ error: 'Choose whether this time is billable.' }, 400)
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(ownerSub, input.projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const entryId = id()
  const timestamp = now()
  await db
    .prepare(
      `INSERT INTO time_entries (id, owner_sub, project_id, account_sub, user_name, work_date, minutes, description, billable, rate_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      entryId,
      ownerSub,
      input.projectId,
      c.get('identity').sub,
      c.get('identity').name ?? c.get('identity').email,
      input.workDate,
      input.minutes,
      description,
      input.billable,
      input.rateCents,
      timestamp,
      timestamp,
    )
    .run()
  const row = await db
    .prepare(`SELECT t.*, p.name AS project_name FROM time_entries t JOIN projects p ON p.id = t.project_id WHERE t.owner_sub = ? AND t.id = ?`)
    .bind(ownerSub, entryId)
    .first<TimeEntryRow>()
  if (!row) throw new Error('Time entry was saved but could not be reloaded.')
  return privateJson(c, { entry: entryView(row) }, 201)
})

billing.delete('/time/:id', async (c) => {
  const result = await c
    .get('db')
    .prepare(`DELETE FROM time_entries WHERE owner_sub = ? AND id = ? AND invoice_id IS NULL AND status <> 'approved'`)
    .bind(c.get('access').ownerSub, c.req.param('id'))
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Only unbilled, non-approved time can be deleted.' }, 409)
  return privateJson(c, { ok: true })
})

async function reloadEntry(db: AppContext['Variables']['db'], ownerSub: string, entryId: string) {
  const row = await db
    .prepare(`SELECT t.*, p.name AS project_name FROM time_entries t JOIN projects p ON p.id = t.project_id WHERE t.owner_sub = ? AND t.id = ?`)
    .bind(ownerSub, entryId)
    .first<TimeEntryRow>()
  if (!row) throw new Error('Time entry was updated but could not be reloaded.')
  return entryView(row)
}

const reviewerRole = (role: string) => role === 'owner' || role === 'admin'

// A team member submits their own week of time for review. Only drafted or
// previously rejected time can be submitted, and only before it is invoiced.
billing.post('/time/:id/submit', async (c) => {
  const result = await c
    .get('db')
    .prepare(
      `UPDATE time_entries SET status = 'submitted', submitted_at = ?, updated_at = ?
       WHERE owner_sub = ? AND id = ? AND account_sub = ? AND invoice_id IS NULL AND status IN ('draft','rejected')`,
    )
    .bind(now(), now(), c.get('access').ownerSub, c.req.param('id'), c.get('identity').sub)
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Only your own draft or rejected unbilled time can be submitted.' }, 409)
  return privateJson(c, { entry: await reloadEntry(c.get('db'), c.get('access').ownerSub, c.req.param('id')) })
})

billing.post('/time/:id/approve', async (c) => {
  if (!reviewerRole(c.get('access').role)) return c.json({ error: 'Only an owner or admin can approve time.' }, 403)
  const result = await c
    .get('db')
    .prepare(`UPDATE time_entries SET status = 'approved', reviewed_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ? AND status = 'submitted'`)
    .bind(now(), now(), c.get('access').ownerSub, c.req.param('id'))
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Only submitted time can be approved.' }, 409)
  return privateJson(c, { entry: await reloadEntry(c.get('db'), c.get('access').ownerSub, c.req.param('id')) })
})

billing.post('/time/:id/reject', async (c) => {
  if (!reviewerRole(c.get('access').role)) return c.json({ error: 'Only an owner or admin can reject time.' }, 403)
  const result = await c
    .get('db')
    .prepare(`UPDATE time_entries SET status = 'rejected', reviewed_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ? AND status = 'submitted'`)
    .bind(now(), now(), c.get('access').ownerSub, c.req.param('id'))
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Only submitted time can be rejected.' }, 409)
  return privateJson(c, { entry: await reloadEntry(c.get('db'), c.get('access').ownerSub, c.req.param('id')) })
})

billing.get('/invoices', async (c) => {
  const rows = await c
    .get('db')
    .prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? ORDER BY i.created_at DESC LIMIT 500`)
    .bind(c.get('access').ownerSub)
    .all<InvoiceRow>()
  return privateJson(c, { items: rows.results.map(invoiceView) })
})

billing.post('/invoices', async (c) => {
  const input = await c.req.json<{
        projectId?: unknown
    timeEntryIds?: unknown
    fixedAmountCents?: unknown
    description?: unknown
    issueDate?: unknown
    dueDate?: unknown
    taxRateBps?: unknown
    notes?: unknown
  }>()
  if (typeof input.projectId !== 'string' || !UUID_PATTERN.test(input.projectId)) return c.json({ error: 'Choose a project.' }, 400)
  // A project is billed at its agreed fixed cost: one line, no hours. Hourly
  // billing stays available by selecting unbilled time entries instead.
  const fixedAmountCents = input.fixedAmountCents
  const isFixedFee = fixedAmountCents !== undefined && fixedAmountCents !== null
  if (isFixedFee && (!Number.isSafeInteger(fixedAmountCents) || Number(fixedAmountCents) < 1 || Number(fixedAmountCents) > 100_000_000_00)) {
    return c.json({ error: 'Enter a fixed project amount above zero.' }, 400)
  }
  const timeEntryIds = isFixedFee
    ? []
    : Array.isArray(input.timeEntryIds)
      ? [...new Set(input.timeEntryIds.filter((value): value is string => typeof value === 'string' && UUID_PATTERN.test(value)))]
      : []
  if (!isFixedFee && (!timeEntryIds.length || timeEntryIds.length > 200)) return c.json({ error: 'Select between 1 and 200 unbilled time entries.' }, 400)
  const issueDate = input.issueDate === undefined ? new Date().toISOString().slice(0, 10) : input.issueDate
  if (!validDate(issueDate) || (input.dueDate !== undefined && input.dueDate !== null && !validDate(input.dueDate))) {
    return c.json({ error: 'Enter valid invoice and due dates.' }, 400)
  }
  if (!Number.isInteger(input.taxRateBps) || Number(input.taxRateBps) < 0 || Number(input.taxRateBps) > 10_000) {
    return c.json({ error: 'Tax must be between 0% and 100%.' }, 400)
  }
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 1000) || null : null
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const project = await db
    .prepare(
      `SELECT p.id, p.name, p.client_id, p.currency, cl.name AS client_name
       FROM projects p LEFT JOIN clients cl ON cl.id = p.client_id AND cl.owner_sub = p.owner_sub
       WHERE p.owner_sub = ? AND p.id = ?`,
    )
    .bind(ownerSub, input.projectId)
    .first<{ id: string; name: string; client_id: string | null; client_name: string | null; currency: string | null }>()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  if (!project.client_id || !project.client_name) return c.json({ error: 'Link this project to a client before invoicing.' }, 400)
  interface InvoiceLine {
    timeEntryId: string | null
    description: string
    minutes: number
    rateCents: number
    amountCents: number
  }
  let lines: InvoiceLine[]
  if (isFixedFee) {
    const requested = typeof input.description === 'string' ? input.description.trim().slice(0, 300) : ''
    lines = [{
      timeEntryId: null,
      description: requested || `Fixed project fee — ${project.name}`,
      minutes: 0,
      rateCents: 0,
      amountCents: Number(fixedAmountCents),
    }]
  } else {
    const placeholders = timeEntryIds.map(() => '?').join(', ')
    const entries = await db
      .prepare(
        `SELECT id, minutes, description, rate_cents FROM time_entries
         WHERE owner_sub = ? AND project_id = ? AND invoice_id IS NULL AND billable = TRUE AND rate_cents > 0
           AND status IN ('draft','approved') AND id IN (${placeholders})`,
      )
      .bind(ownerSub, input.projectId, ...timeEntryIds)
      .all<{ id: string; minutes: number; description: string; rate_cents: number | string }>()
    if (entries.results.length !== timeEntryIds.length) {
      return c.json({ error: 'Some selected entries are missing, already invoiced, non-billable, or have no rate.' }, 409)
    }
    lines = entries.results.map((entry) => {
      const minutes = Number(entry.minutes)
      const rateCents = Number(entry.rate_cents)
      const amountCents = Math.round((minutes * rateCents) / 60)
      if (!Number.isSafeInteger(amountCents)) throw new Error('Invoice line amount exceeds the supported range.')
      return { timeEntryId: entry.id, description: entry.description, minutes, rateCents, amountCents }
    })
  }
  const subtotalCents = lines.reduce((sum, line) => sum + line.amountCents, 0)
  const taxRateBps = Number(input.taxRateBps)
  const taxCents = Math.round((subtotalCents * taxRateBps) / 10_000)
  const totalCents = subtotalCents + taxCents
  if (![subtotalCents, taxCents, totalCents].every(Number.isSafeInteger)) return c.json({ error: 'Invoice total exceeds the supported range.' }, 400)
  const counter = await db
    .prepare(
      `INSERT INTO invoice_counters (owner_sub, next_number) VALUES (?, 2)
       ON CONFLICT (owner_sub) DO UPDATE SET next_number = invoice_counters.next_number + 1
       RETURNING next_number - 1 AS number`,
    )
    .bind(ownerSub)
    .first<{ number: string | number }>()
  if (!counter) throw new Error('Invoice number allocation failed.')
  const invoiceId = id()
  const timestamp = now()
  const invoiceNumber = `INV-${new Date(`${issueDate}T00:00:00Z`).getUTCFullYear()}-${String(counter.number).padStart(5, '0')}`
  await db.batch([
    db.prepare(
      `INSERT INTO invoices (id, owner_sub, client_id, project_id, invoice_number, client_name, project_name, currency, status, issue_date, due_date, tax_rate_bps, subtotal_cents, tax_cents, total_cents, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(invoiceId, ownerSub, project.client_id, project.id, invoiceNumber, project.client_name, project.name, project.currency === 'USD' ? 'USD' : 'GHS', issueDate, input.dueDate ?? null, taxRateBps, subtotalCents, taxCents, totalCents, notes, timestamp, timestamp),
    ...lines.flatMap((line) => {
      const insert = db
        .prepare(`INSERT INTO invoice_lines (id, owner_sub, invoice_id, time_entry_id, description, minutes, rate_cents, amount_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), ownerSub, invoiceId, line.timeEntryId, line.description, line.minutes, line.rateCents, line.amountCents)
      if (!line.timeEntryId) return [insert]
      return [
        insert,
        db.prepare(`UPDATE time_entries SET invoice_id = ?, updated_at = ? WHERE owner_sub = ? AND id = ? AND invoice_id IS NULL`)
          .bind(invoiceId, timestamp, ownerSub, line.timeEntryId),
      ]
    }),
  ])
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, invoiceId).first<InvoiceRow>()
  if (!invoice) throw new Error('Invoice was created but could not be reloaded.')
  return privateJson(c, { invoice: invoiceView(invoice) }, 201)
})

billing.get('/invoices/:id/print', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, c.req.param('id')).first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  const rows = await db
    .prepare(`SELECT * FROM invoice_lines WHERE owner_sub = ? AND invoice_id = ? ORDER BY id`)
    .bind(ownerSub, invoice.id)
    .all<Record<string, unknown>>()
  const lines = rows.results.map(lineView)
  const hasHours = lines.some((line) => line.minutes > 0)
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${html(invoice.invoice_number)}</title><style>
    body{font:15px system-ui,sans-serif;color:#202127;margin:40px auto;max-width:800px;padding:0 24px}header{display:flex;justify-content:space-between;border-bottom:2px solid #222;padding-bottom:20px}h1{font-size:28px;margin:0}table{width:100%;border-collapse:collapse;margin-top:30px}th,td{text-align:left;padding:10px;border-bottom:1px solid #ddd}th:last-child,td:last-child{text-align:right}.totals{margin:24px 0 0 auto;width:280px}.totals div{display:flex;justify-content:space-between;padding:5px 0}.total{font-weight:700;border-top:2px solid #222;margin-top:6px;padding-top:10px!important}.muted{color:#777;font-size:13px}.notes{white-space:pre-wrap;margin-top:32px}@media print{body{margin:0 auto}button{display:none}}
    </style><body><button onclick="window.print()">Print / Save as PDF</button><header><div><h1>Invoice</h1><p>${html(invoice.client_name)}<br>${html(invoice.project_name)}</p></div><div><strong>${html(invoice.invoice_number)}</strong><p>Issued: ${html(invoice.issue_date)}<br>Due: ${html(invoice.due_date ?? '—')}<br>Status: ${html(invoice.status)}${invoice.paid_at ? `<br>Paid: ${new Date(Number(invoice.paid_at)).toISOString().slice(0, 10)}` : ''}</p></div></header><table>${hasHours ? `<thead><tr><th>Work</th><th>Time</th><th>Rate / hour</th><th>Amount</th></tr></thead><tbody>${lines.map((line) => `<tr><td>${html(line.description)}</td><td>${(line.minutes / 60).toFixed(2)} h</td><td>${amount(line.rateCents, invoice.currency)}</td><td>${amount(line.amountCents, invoice.currency)}</td></tr>`).join('')}</tbody>` : `<thead><tr><th>Description</th><th>Amount</th></tr></thead><tbody>${lines.map((line) => `<tr><td>${html(line.description)}</td><td>${amount(line.amountCents, invoice.currency)}</td></tr>`).join('')}</tbody>`}</table><div class="totals"><div><span>Subtotal</span><span>${amount(Number(invoice.subtotal_cents), invoice.currency)}</span></div><div><span>Tax (${(Number(invoice.tax_rate_bps) / 100).toFixed(2)}%)</span><span>${amount(Number(invoice.tax_cents), invoice.currency)}</span></div><div class="total"><span>Total</span><span>${amount(Number(invoice.total_cents), invoice.currency)}</span></div></div>${invoice.notes ? `<p class="notes">${html(invoice.notes)}</p>` : ''}<p class="muted">Generated by Delivery Studio. Tax rate is user-entered and is not a jurisdictional calculation.</p></body></html>`
  c.header('Content-Type', 'text/html; charset=utf-8')
  c.header('Content-Disposition', `inline; filename="${html(invoice.invoice_number)}.html"`)
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
  return c.body(body)
})

billing.get('/invoices/:id/receipt', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, c.req.param('id')).first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  if (invoice.status !== 'paid') return c.json({ error: 'A receipt is available once the invoice is paid.' }, 409)
  const rows = await db
    .prepare(`SELECT * FROM invoice_lines WHERE owner_sub = ? AND invoice_id = ? ORDER BY id`)
    .bind(ownerSub, invoice.id)
    .all<Record<string, unknown>>()
  const body = receiptHtml(invoice, rows.results.map(lineView))
  c.header('Content-Type', 'text/html; charset=utf-8')
  c.header('Content-Disposition', `inline; filename="${invoice.invoice_number}-receipt.html"`)
  c.header('Cache-Control', 'private, no-store')
  c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
  return c.body(body)
})

billing.get('/invoices/:id', async (c) => {
  const ownerSub = c.get('access').ownerSub
  const db = c.get('db')
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, c.req.param('id')).first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  const rows = await db.prepare(`SELECT * FROM invoice_lines WHERE owner_sub = ? AND invoice_id = ? ORDER BY id`).bind(ownerSub, invoice.id).all<Record<string, unknown>>()
  return privateJson(c, { invoice: invoiceView(invoice), lines: rows.results.map(lineView) })
})

billing.post('/invoices/:id/issue', async (c) => {
  const result = await c
    .get('db')
    .prepare(`UPDATE invoices SET status = 'issued', updated_at = ? WHERE owner_sub = ? AND id = ? AND status = 'draft'`)
    .bind(now(), c.get('access').ownerSub, c.req.param('id'))
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Draft invoice not found or already issued.' }, 409)
  return privateJson(c, { ok: true })
})

// Starts a Paystack checkout for an issued invoice. The client can also pay from
// their portal; this hands the same link to the delivery team for emailing.
billing.post('/invoices/:id/pay', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const invoice = await db
    .prepare(
      `SELECT i.*, cl.email AS client_email FROM invoices i
       LEFT JOIN clients cl ON cl.id = i.client_id AND cl.owner_sub = i.owner_sub
       WHERE i.owner_sub = ? AND i.id = ?`,
    )
    .bind(ownerSub, c.req.param('id'))
    .first<InvoiceRow & { client_email: string | null }>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  try {
    const { authorizationUrl } = await startInvoicePayment({
      env: c.env,
      db,
      ownerSub,
      invoice: {
        id: invoice.id,
        invoiceNumber: invoice.invoice_number,
        totalCents: Number(invoice.total_cents),
        currency: invoice.currency,
        status: invoice.status,
      },
      email: invoice.client_email,
      origin: appOrigin(c.env, c.req.raw),
    })
    return privateJson(c, { authorizationUrl })
  } catch (error) {
    const status = error instanceof PaymentError ? error.status : 502
    return c.json({ error: error instanceof Error ? error.message : 'Could not start the payment.' }, status as never)
  }
})

// Bank transfer or cash received outside Paystack. The payment row keeps the
// invoice and its settlement in one place either way.
billing.post('/invoices/:id/paid', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, c.req.param('id')).first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  if (invoice.status === 'paid') return privateJson(c, { invoice: invoiceView(invoice) })
  if (invoice.status !== 'issued') return c.json({ error: 'Only an issued invoice can be marked paid.' }, 409)
  const timestamp = now()
  const reference = `MANUAL-${id().replace(/-/g, '').slice(0, 10).toUpperCase()}`
  await db.batch([
    db
      .prepare(
        `INSERT INTO payments (id, owner_sub, invoice_id, provider, reference, amount_cents, currency, status, channel, paid_at, created_at, updated_at)
         VALUES (?, ?, ?, 'manual', ?, ?, ?, 'success', 'manual', ?, ?, ?)`,
      )
      .bind(id(), ownerSub, invoice.id, reference, Number(invoice.total_cents), invoice.currency, timestamp, timestamp, timestamp),
    db
      .prepare(`UPDATE invoices SET status = 'paid', paid_at = ?, payment_reference = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
      .bind(timestamp, reference, timestamp, ownerSub, invoice.id),
  ])
  const row = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, invoice.id).first<InvoiceRow>()
  if (!row) throw new Error('Invoice was marked paid but could not be reloaded.')
  if (invoice.client_id) {
    // A manual payment still emails a receipt, exactly like a Paystack one.
    try {
      const client = await db
        .prepare(`SELECT email FROM clients WHERE owner_sub = ? AND id = ?`)
        .bind(ownerSub, invoice.client_id)
        .first<{ email: string | null }>()
      if (client?.email) {
        await notifyPaymentReceipt(c.env, db, {
          invoiceNumber: invoice.invoice_number,
          clientName: invoice.client_name,
          totalCents: Number(invoice.total_cents),
          currency: invoice.currency,
          paidAt: timestamp,
        }, client.email)
      }
    } catch (error) {
      console.error('billing', 'manual receipt email failed', error)
    }
  }
  return privateJson(c, { invoice: invoiceView(row) })
})

// Dunning: emails the client a reminder for an issued invoice that is still
// outstanding. The last reminder time is stored so the UI can show it.
billing.post('/invoices/:id/remind', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const invoice = await db.prepare(`${INVOICE_SELECT} WHERE i.owner_sub = ? AND i.id = ?`).bind(ownerSub, c.req.param('id')).first<InvoiceRow>()
  if (!invoice) return c.json({ error: 'Invoice not found.' }, 404)
  if (invoice.status !== 'issued') return c.json({ error: 'Only an issued invoice can be reminded.' }, 409)
  const sent = await notifyInvoiceReminder(
    c.env,
    db,
    ownerSub,
    {
      invoiceNumber: invoice.invoice_number,
      clientId: invoice.client_id,
      totalCents: Number(invoice.total_cents),
      currency: invoice.currency,
      dueDate: invoice.due_date,
    },
    appOrigin(c.env, c.req.raw),
  )
  if (sent) {
    await db.prepare(`UPDATE invoices SET last_reminded_at = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(now(), now(), ownerSub, invoice.id).run()
  }
  return privateJson(c, { sent })
})

billing.delete('/invoices/:id', async (c) => {
  const result = await c
    .get('db')
    .prepare(`DELETE FROM invoices WHERE owner_sub = ? AND id = ? AND status = 'draft'`)
    .bind(c.get('access').ownerSub, c.req.param('id'))
    .run()
  if (result.meta.changes !== 1) return c.json({ error: 'Draft invoice not found or already issued.' }, 404)
  return privateJson(c, { ok: true })
})
