import { createHmac, timingSafeEqual } from 'node:crypto'

import { id as newId, now } from './db'
import type { Database, Env } from './env'
import { notifyPaymentReceipt } from './notify'
import { ensureRenewalInvoice } from './renewals'
import { storedPaystack, type PaystackConfig } from './settings'
import { advanceRenewal } from './recurrence'
import { INVOICE_CURRENCY } from '../shared/types'

// Paystack collects invoice payments in Ghana cedis. The server initialises a
// transaction for an issued invoice, and either the browser callback or the
// signed webhook settles it — whichever arrives first wins, because settlement
// only moves a pending payment row forward.
const PAYSTACK_API = 'https://api.paystack.co'

export class PaymentError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'PaymentError'
  }
}

interface Envelope<T> {
  status?: boolean
  message?: string
  data?: T
}

async function paystackRequest<T>(secretKey: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${PAYSTACK_API}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new PaymentError(502, 'Paystack could not be reached. Try again in a moment.')
  }
  const raw = await response.text()
  let parsed: Envelope<T> | null = null
  try {
    parsed = raw ? (JSON.parse(raw) as Envelope<T>) : null
  } catch {
    parsed = null
  }
  if (!response.ok || !parsed?.status || parsed.data === undefined) {
    throw new PaymentError(502, parsed?.message?.slice(0, 200) || `Paystack returned HTTP ${response.status}.`)
  }
  return parsed.data
}

interface InitializedTransaction {
  authorization_url: string
  access_code: string
  reference: string
}

export interface PaystackTransaction {
  status: string
  reference: string
  amount: number
  currency: string
  channel?: string | null
  paid_at?: string | null
  customer?: { email?: string | null } | null
  /** Present on a recurring charge created from a Paystack plan. */
  plan?: { plan_code?: string | null } | null
}

export async function initializeTransaction(
  config: PaystackConfig,
  input: {
    email: string
    amount: number
    reference: string
    currency: string
    callbackUrl: string
    metadata: Record<string, string>
    /** When set, Paystack stores the card and charges this plan each cycle. */
    plan?: string
  },
): Promise<InitializedTransaction> {
  return paystackRequest<InitializedTransaction>(config.secretKey, '/transaction/initialize', {
    email: input.email,
    amount: input.amount,
    currency: input.currency,
    reference: input.reference,
    callback_url: input.callbackUrl,
    metadata: input.metadata,
    ...(input.plan ? { plan: input.plan } : {}),
  })
}

/** Creates the Paystack plan behind a recurring agreement. */
export async function createPlan(
  config: PaystackConfig,
  input: { name: string; amount: number; interval: 'monthly' | 'annually'; currency: string },
): Promise<{ plan_code: string }> {
  return paystackRequest<{ plan_code: string }>(config.secretKey, '/plan', {
    name: input.name,
    amount: input.amount,
    interval: input.interval,
    currency: input.currency,
  })
}

export async function verifyTransaction(config: PaystackConfig, reference: string): Promise<PaystackTransaction> {
  return paystackRequest<PaystackTransaction>(config.secretKey, `/transaction/verify/${encodeURIComponent(reference)}`)
}

/** Paystack signs the raw webhook body with HMAC-SHA512 of the secret key. */
export function paystackSignature(rawBody: string, secretKey: string): string {
  return createHmac('sha512', secretKey).update(rawBody).digest('hex')
}

export function validPaystackSignature(rawBody: string, signature: string | null | undefined, secretKey: string): boolean {
  if (!signature) return false
  const expected = Buffer.from(paystackSignature(rawBody, secretKey), 'utf8')
  const supplied = Buffer.from(signature.trim().toLowerCase(), 'utf8')
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
}

export interface PayableInvoice {
  id: string
  invoiceNumber: string
  totalCents: number
  currency: string
  status: string
}

/** Creates a pending payment row and asks Paystack for a checkout URL. */
export async function startInvoicePayment(input: {
  env: Env
  db: Database
  ownerSub: string
  invoice: PayableInvoice
  email: string | null
  origin: string
}): Promise<{ authorizationUrl: string; reference: string }> {
  const { env, db, ownerSub, invoice, origin } = input
  if (invoice.status === 'paid') throw new PaymentError(409, 'This invoice is already paid.')
  if (invoice.status !== 'issued') throw new PaymentError(409, 'Issue this invoice before collecting payment.')
  if (invoice.currency !== INVOICE_CURRENCY) throw new PaymentError(400, `Paystack collects ${INVOICE_CURRENCY} only.`)
  const amount = Math.round(invoice.totalCents)
  if (!Number.isSafeInteger(amount) || amount < 100) throw new PaymentError(400, 'Paystack needs a total of at least GH₵1.00.')
  const email = input.email?.trim()
  if (!email || !email.includes('@')) throw new PaymentError(400, 'Add an email address to the client before collecting payment.')
  const config = await storedPaystack(db, env)
  if (!config) throw new PaymentError(503, 'Paystack is not set up. Add the secret key in Settings → Payments.')

  const reference = `APX-${invoice.invoiceNumber}-${newId().replace(/-/g, '').slice(0, 10).toUpperCase()}`
  const timestamp = now()
  await db
    .prepare(
      `INSERT INTO payments (id, owner_sub, invoice_id, provider, reference, amount_cents, currency, status, customer_email, created_at, updated_at)
       VALUES (?, ?, ?, 'paystack', ?, ?, ?, 'pending', ?, ?, ?)`,
    )
    .bind(newId(), ownerSub, invoice.id, reference, amount, invoice.currency, email, timestamp, timestamp)
    .run()

  try {
    const transaction = await initializeTransaction(config, {
      email,
      amount,
      reference,
      currency: invoice.currency,
      callbackUrl: `${origin}/api/portal/payments/callback`,
      metadata: { invoice_id: invoice.id, invoice_number: invoice.invoiceNumber },
    })
    return { authorizationUrl: transaction.authorization_url, reference }
  } catch (error) {
    await db.prepare(`UPDATE payments SET status = 'failed', updated_at = ? WHERE reference = ?`).bind(now(), reference).run()
    if (error instanceof PaymentError) throw error
    throw new PaymentError(502, error instanceof Error ? error.message : 'Paystack could not start the payment.')
  }
}

export interface PaymentOutcome {
  status: string
  amount: number
  currency: string
  channel?: string | null
  paidAt?: number | null
  customerEmail?: string | null
}

export interface Settlement {
  settled: boolean
  invoiceId: string | null
  reason: string
}

/** Moves a pending payment to its final state and marks the invoice paid. */
export async function settlePayment(db: Database, reference: string, outcome: PaymentOutcome, env?: Env): Promise<Settlement> {
  const payment = await db
    .prepare(`SELECT id, owner_sub, invoice_id, amount_cents, currency, status FROM payments WHERE reference = ?`)
    .bind(reference)
    .first<{ id: string; owner_sub: string; invoice_id: string; amount_cents: number | string; currency: string; status: string }>()
  if (!payment) return { settled: false, invoiceId: null, reason: 'unknown_reference' }
  if (payment.status === 'success') return { settled: true, invoiceId: payment.invoice_id, reason: 'already_settled' }

  const timestamp = now()
  if (outcome.status !== 'success') {
    await db
      .prepare(`UPDATE payments SET status = ?, channel = ?, updated_at = ? WHERE reference = ? AND status = 'pending'`)
      .bind(outcome.status === 'abandoned' ? 'abandoned' : 'failed', outcome.channel ?? null, timestamp, reference)
      .run()
    return { settled: false, invoiceId: payment.invoice_id, reason: outcome.status }
  }
  if (Math.round(Number(payment.amount_cents)) !== Math.round(outcome.amount) || payment.currency !== outcome.currency) {
    console.error('payments', `reference ${reference} did not match the amount or currency on file`)
    return { settled: false, invoiceId: payment.invoice_id, reason: 'mismatch' }
  }
  const paidAt = outcome.paidAt && Number.isFinite(outcome.paidAt) ? outcome.paidAt : timestamp
  await db.batch([
    db
      .prepare(`UPDATE payments SET status = 'success', channel = ?, customer_email = ?, paid_at = ?, updated_at = ? WHERE reference = ? AND status <> 'success'`)
      .bind(outcome.channel ?? null, outcome.customerEmail ?? null, paidAt, timestamp, reference),
    db
      .prepare(`UPDATE invoices SET status = 'paid', paid_at = ?, payment_reference = ?, updated_at = ? WHERE owner_sub = ? AND id = ? AND status <> 'paid'`)
      .bind(paidAt, reference, timestamp, payment.owner_sub, payment.invoice_id),
  ])
  // A paid renewal invoice moves its agreement to the next billing cycle.
  const renewalRow = await db
    .prepare(
      `SELECT i.service_id, s.next_renewal, s.cycle, s.status AS agreement_status
       FROM invoices i
       LEFT JOIN service_agreements s ON s.id = i.service_id AND s.owner_sub = i.owner_sub
       WHERE i.owner_sub = ? AND i.id = ?`,
    )
    .bind(payment.owner_sub, payment.invoice_id)
    .first<{ service_id: string | null; next_renewal: string | null; cycle: string | null; agreement_status: string | null }>()
  if (renewalRow?.service_id && renewalRow.agreement_status === 'active') {
    await db
      .prepare(`UPDATE service_agreements SET next_renewal = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`)
      .bind(
        advanceRenewal(renewalRow.next_renewal, renewalRow.cycle ?? 'monthly', new Date(paidAt).toISOString().slice(0, 10)),
        timestamp,
        payment.owner_sub,
        renewalRow.service_id,
      )
      .run()
  }
  if (env) {
    // A paid invoice emails its client a receipt; a refused message must never
    // fail the settlement that already succeeded.
    try {
      const receipt = await db
        .prepare(
          `SELECT i.invoice_number, i.client_name, i.total_cents, i.currency, i.paid_at, cl.email AS client_email
           FROM invoices i LEFT JOIN clients cl ON cl.id = i.client_id AND cl.owner_sub = i.owner_sub
           WHERE i.owner_sub = ? AND i.id = ?`,
        )
        .bind(payment.owner_sub, payment.invoice_id)
        .first<{ invoice_number: string; client_name: string | null; total_cents: string | number; currency: string; paid_at: string | number; client_email: string | null }>()
      if (receipt?.client_email) {
        await notifyPaymentReceipt(env, db, {
          invoiceNumber: receipt.invoice_number,
          clientName: receipt.client_name,
          totalCents: Number(receipt.total_cents),
          currency: receipt.currency,
          paidAt: Number(receipt.paid_at),
        }, receipt.client_email)
      }
    } catch (error) {
      console.error('payments', `receipt email for ${reference} failed`, error)
    }
  }
  return { settled: true, invoiceId: payment.invoice_id, reason: 'paid' }
}

/**
 * Settles a recurring charge created from a Paystack plan. The first charge and
 * every cycle arrive as charge.success with a plan code; the agreement is found
 * by that plan, a renewal invoice is issued for the cycle just charged, and the
 * ordinary settlement path records the payment and advances the renewal date.
 */
export async function settleSubscriptionCharge(env: Env, db: Database, transaction: PaystackTransaction): Promise<Settlement> {
  const planCode = transaction.plan?.plan_code
  if (!planCode) return { settled: false, invoiceId: null, reason: 'no_plan' }
  if (transaction.status !== 'success') return { settled: false, invoiceId: null, reason: transaction.status }
  const agreement = await db
    .prepare(`SELECT id, owner_sub FROM service_agreements WHERE plan_code = ?`)
    .bind(planCode)
    .first<{ id: string; owner_sub: string }>()
  if (!agreement) return { settled: false, invoiceId: null, reason: 'unknown_plan' }
  const existing = await db
    .prepare(`SELECT status, invoice_id FROM payments WHERE reference = ?`)
    .bind(transaction.reference)
    .first<{ status: string; invoice_id: string }>()
  // A retried webhook must not issue a second invoice for the same charge.
  if (existing?.status === 'success') return { settled: true, invoiceId: existing.invoice_id, reason: 'already_settled' }
  const invoice = await ensureRenewalInvoice(db, agreement.owner_sub, agreement.id)
  if (!invoice) return { settled: false, invoiceId: null, reason: 'no_invoice' }
  if (!existing) {
    const timestamp = now()
    await db
      .prepare(
        `INSERT INTO payments (id, owner_sub, invoice_id, provider, reference, amount_cents, currency, status, customer_email, created_at, updated_at)
         VALUES (?, ?, ?, 'paystack', ?, ?, ?, 'pending', ?, ?, ?)
         ON CONFLICT (reference) DO NOTHING`,
      )
      .bind(
        newId(),
        agreement.owner_sub,
        invoice.id,
        transaction.reference,
        Math.round(Number(transaction.amount)),
        String(transaction.currency),
        transaction.customer?.email ?? null,
        timestamp,
        timestamp,
      )
      .run()
  }
  return settlePayment(
    db,
    transaction.reference,
    {
      status: transaction.status,
      amount: Number(transaction.amount),
      currency: transaction.currency,
      channel: transaction.channel ?? null,
      paidAt: transaction.paid_at ? Date.parse(transaction.paid_at) : null,
      customerEmail: transaction.customer?.email ?? null,
    },
    env,
  )
}

/** Asks Paystack directly, then settles. Used by the browser callback. */
export async function verifyAndSettle(env: Env, db: Database, reference: string): Promise<Settlement> {
  const config = await storedPaystack(db, env)
  if (!config) throw new PaymentError(503, 'Paystack is not set up.')
  const transaction = await verifyTransaction(config, reference)
  // The first charge of a plan subscription has no checkout payment row, so it
  // settles through the recurring path instead of an unknown reference.
  if (transaction.plan?.plan_code) return settleSubscriptionCharge(env, db, transaction)
  return settlePayment(
    db,
    reference,
    {
      status: transaction.status,
      amount: Number(transaction.amount),
      currency: transaction.currency,
      channel: transaction.channel ?? null,
      paidAt: transaction.paid_at ? Date.parse(transaction.paid_at) : null,
      customerEmail: transaction.customer?.email ?? null,
    },
    env,
  )
}
