import type { ServiceAgreement, ServiceCycle, ServiceKind, ServiceStatus } from '../shared/types'

// Cycle arithmetic shared by the services register, renewal invoices and the
// dashboard, so a monthly figure means the same thing everywhere.

export const CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 }

export const monthlyCents = (amountCents: number, cycle: string): number =>
  cycle === 'yearly'
    ? Math.round(amountCents / 12)
    : cycle === 'quarterly'
      ? Math.round(amountCents / 3)
      : amountCents

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** Moves a YYYY-MM-DD date forward by whole calendar days. */
export function addDays(date: string, days: number): string {
  const target = new Date(`${date}T00:00:00.000Z`)
  target.setUTCDate(target.getUTCDate() + days)
  return target.toISOString().slice(0, 10)
}

/** Moves a date forward by whole months, keeping the day where possible. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target.toISOString().slice(0, 10)
}

/** The next renewal after the current one, or from today when it has lapsed. */
export function advanceRenewal(nextRenewal: string | null, cycle: string, today: string): string {
  const base = validDate(nextRenewal) && new Date(nextRenewal) > new Date(today) ? nextRenewal : today
  return addMonths(base, CYCLE_MONTHS[cycle] ?? 1)
}

export const serviceView = (row: Record<string, unknown>): ServiceAgreement => {
  const cycle = row.cycle as ServiceCycle
  const amountCents = Number(row.amount_cents)
  return {
    id: row.id as string,
    clientId: (row.client_id as string | null) ?? null,
    clientName: (row.client_name as string | null) ?? null,
    kind: row.kind as ServiceKind,
    name: row.name as string,
    provider: (row.provider as string | null) ?? null,
    amountCents,
    currency: row.currency as string,
    cycle,
    startDate: (row.start_date as string | null) ?? null,
    nextRenewal: (row.next_renewal as string | null) ?? null,
    status: row.status as ServiceStatus,
    autoRenew: Boolean(row.auto_renew),
    notes: (row.notes as string | null) ?? null,
    monthlyCents: monthlyCents(amountCents, cycle),
    planCode: (row.plan_code as string | null) ?? null,
    subscriptionCode: (row.subscription_code as string | null) ?? null,
    deliverables: [],
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}
