import { timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'

import { appOrigin } from '../auth'
import { requireDb } from '../db'
import type { AppContext } from '../env'
import { notifyRenewalInvoice } from '../notify'
import { PaymentError, startInvoicePayment } from '../payments'
import { addDays } from '../recurrence'
import { ensureRenewalInvoice } from '../renewals'

// Scheduled work that has no signed-in user. The shared token is the auth, so
// the same endpoint can be called by aaPanel cron or any scheduler.
export const jobs = new Hono<AppContext>()

const LEAD_DAYS = 14

function tokenMatches(expected: string, supplied: string | undefined): boolean {
  if (!supplied) return false
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(supplied, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

// Issues renewal invoices for every active agreement due in the next two weeks
// (or already overdue), then emails the client a Paystack link when possible.
// Calling it daily is safe: one unpaid invoice per agreement is reused.
jobs.post('/renewals', requireDb, async (c) => {
  const expected = c.env.RENEWALS_TOKEN
  if (!expected) return c.json({ error: 'Set RENEWALS_TOKEN to enable renewal invoicing.' }, 503)
  if (!tokenMatches(expected, c.req.header('x-renewals-token'))) return c.json({ error: 'Invalid renewals token.' }, 401)

  const db = c.get('db')
  const today = new Date().toISOString().slice(0, 10)
  const dueBy = addDays(today, LEAD_DAYS)
  const origin = appOrigin(c.env, c.req.raw)
  const owners = await db
    .prepare(`SELECT DISTINCT owner_sub FROM service_agreements WHERE status = 'active' AND next_renewal IS NOT NULL AND next_renewal <= ?`)
    .bind(dueBy)
    .all<{ owner_sub: string }>()

  let issued = 0
  let notified = 0
  for (const { owner_sub: owner } of owners.results) {
    const agreements = await db
      .prepare(`SELECT id FROM service_agreements WHERE owner_sub = ? AND status = 'active' AND next_renewal IS NOT NULL AND next_renewal <= ?`)
      .bind(owner, dueBy)
      .all<{ id: string }>()
    for (const { id: serviceId } of agreements.results) {
      const invoice = await ensureRenewalInvoice(db, owner, serviceId)
      if (!invoice?.created) continue
      issued += 1
      let payUrl: string | null = null
      if (invoice.email) {
        try {
          const started = await startInvoicePayment({
            env: c.env,
            db,
            ownerSub: owner,
            invoice: {
              id: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              totalCents: invoice.totalCents,
              currency: invoice.currency,
              status: 'issued',
            },
            email: invoice.email,
            origin,
          })
          payUrl = started.authorizationUrl
        } catch (error) {
          // An unpaid renewal invoice is still useful without a checkout link.
          if (!(error instanceof PaymentError)) throw error
        }
      }
      await notifyRenewalInvoice(c.env, db, owner, invoice, payUrl, origin)
      notified += 1
    }
  }
  return c.json({ checked: owners.results.length, issued, notified })
})
