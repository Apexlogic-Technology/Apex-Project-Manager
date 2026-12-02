import { Hono } from 'hono'

import { requireDb } from '../db'
import type { AppContext } from '../env'
import { settlePayment, settleSubscriptionCharge, validPaystackSignature } from '../payments'
import { storedPaystack } from '../settings'

// Public Paystack webhook. It is mounted outside the authenticated API on
// purpose: Paystack calls it server-to-server, so authenticity comes from the
// HMAC-SHA512 signature over the raw body rather than a session cookie.
export const paymentWebhook = new Hono<AppContext>()

paymentWebhook.post('/paystack', requireDb, async (c) => {
  const db = c.get('db')
  const config = await storedPaystack(db, c.env)
  if (!config) return c.json({ error: 'Paystack is not configured.' }, 503)

  const rawBody = await c.req.text()
  if (!validPaystackSignature(rawBody, c.req.header('x-paystack-signature'), config.secretKey)) {
    return c.json({ error: 'Invalid signature.' }, 401)
  }

  let event: { event?: string; data?: Record<string, unknown> } | null = null
  try {
    event = JSON.parse(rawBody) as { event?: string; data?: Record<string, unknown> }
  } catch {
    return c.json({ error: 'Invalid payload.' }, 400)
  }
  if (!event?.data) return c.json({ ok: true })

  const reference = typeof event.data.reference === 'string' ? event.data.reference : null
  if (event.event !== 'charge.success' || !reference) return c.json({ ok: true })

  const customer = event.data.customer as { email?: string } | undefined
  const paidAt = typeof event.data.paid_at === 'string' ? Date.parse(event.data.paid_at) : NaN
  const plan = event.data.plan as { plan_code?: string | null } | undefined
  if (plan?.plan_code) {
    // A plan charge has no checkout payment row; it is settled against the
    // renewal invoice for the cycle Paystack just charged.
    const result = await settleSubscriptionCharge(c.env, db, {
      status: 'success',
      reference,
      amount: Number(event.data.amount),
      currency: String(event.data.currency ?? ''),
      channel: typeof event.data.channel === 'string' ? event.data.channel : null,
      paid_at: Number.isFinite(paidAt) ? new Date(paidAt).toISOString() : null,
      customer: customer ?? null,
      plan: { plan_code: plan.plan_code },
    })
    if (!result.settled && result.reason === 'unknown_plan') return c.json({ error: 'Unknown plan.' }, 404)
    return c.json({ ok: true })
  }
  const result = await settlePayment(
    db,
    reference,
    {
      status: 'success',
      amount: Number(event.data.amount),
      currency: String(event.data.currency ?? ''),
      channel: typeof event.data.channel === 'string' ? event.data.channel : null,
      paidAt: Number.isFinite(paidAt) ? paidAt : null,
      customerEmail: customer?.email ?? null,
    },
    c.env,
  )
  if (!result.settled && result.reason === 'unknown_reference') return c.json({ error: 'Unknown reference.' }, 404)
  return c.json({ ok: true })
})
