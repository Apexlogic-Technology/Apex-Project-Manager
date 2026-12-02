import { CalendarClock, LifeBuoy, Pencil, Plus, Receipt, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ServiceForm } from '../components/forms'
import { Badge, Button, EmptyState, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useServices } from '../lib/api'
import { moneyFromCents } from '../lib/format'
import { SERVICE_CYCLES, SERVICE_KINDS, type ServiceAgreement } from '../../shared/types'

// Support and renewals are not projects: they are recurring commitments a
// client keeps paying for, so they get their own register and billing cycle.

const today = () => new Date().toISOString().slice(0, 10)
const daysUntil = (date: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000)
const dateLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const cycleLabel = (key: string) => SERVICE_CYCLES.find((c) => c.key === key)?.label.toLowerCase() ?? key
const statusTone = { active: 'success', paused: 'warning', cancelled: 'neutral' } as const
const statusLabel = { active: 'Active', paused: 'Paused', cancelled: 'Cancelled' } as const

function RenewalNote({ service }: { service: ServiceAgreement }) {
  if (!service.nextRenewal) return <span className="text-[12px] text-faint">no renewal date set</span>
  const days = daysUntil(service.nextRenewal)
  if (service.status !== 'active') return <span className="text-[12px] text-faint">next {dateLabel(service.nextRenewal)}</span>
  if (days < 0) return <Badge tone="danger">Overdue {Math.abs(days)}d</Badge>
  if (days <= 30) return <Badge tone="warning">{days === 0 ? 'Due today' : `Due in ${days}d`}</Badge>
  return <span className="text-[12px] text-faint">next {dateLabel(service.nextRenewal)}</span>
}

export function Services() {
  const toast = useToast()
  const [kind, setKind] = useState('')
  const [form, setForm] = useState<{ service?: ServiceAgreement } | null>(null)
  const { data, isLoading } = useServices(kind)

  const renew = useApiMutation((serviceId: string) => api(`/services/${serviceId}/renew`, { method: 'POST' }), ['services'], {
    onSuccess: () => toast('Renewal recorded'),
  })
  const invoice = useApiMutation((serviceId: string) => api<{ ok: boolean }>(`/services/${serviceId}/invoice`, { method: 'POST' }), ['services'], {
    onSuccess: () => toast('Renewal invoice issued'),
    onError: (error) => toast(error.message, 'danger'),
  })
  const remove = useApiMutation((serviceId: string) => api(`/services/${serviceId}`, { method: 'DELETE' }), ['services'], {
    onSuccess: () => toast('Agreement deleted'),
  })

  const items = data?.items ?? []
  const active = items.filter((service) => service.status === 'active')
  const monthly = active.reduce((sum, service) => sum + service.monthlyCents, 0)
  const dueSoon = active.filter((service) => service.nextRenewal && daysUntil(service.nextRenewal) <= 30)

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader
        title="Support & renewals"
        subtitle="Maintenance and support clients keep paying for, plus domains, servers and other subscriptions that come up for renewal."
        actions={
          <Button variant="primary" onClick={() => setForm({})}>
            <Plus />
            Add agreement
          </Button>
        }
      />

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-card border border-line bg-bg p-4">
          <p className="text-[12.5px] text-muted">Active agreements</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{active.length}</p>
          <p className="text-[11.5px] text-faint">{active.filter((service) => service.kind === 'support').length} support · {active.filter((service) => service.kind === 'renewal').length} renewals</p>
        </div>
        <div className="rounded-card border border-line bg-bg p-4">
          <p className="text-[12.5px] text-muted">Recurring value</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{moneyFromCents(monthly)}</p>
          <p className="text-[11.5px] text-faint">per month, active agreements only</p>
        </div>
        <div className="rounded-card border border-line bg-bg p-4">
          <p className="text-[12.5px] text-muted">Needs attention</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{dueSoon.length}</p>
          <p className="text-[11.5px] text-faint">due or overdue within 30 days</p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Select value={kind} onChange={(event) => setKind(event.target.value)} className="w-[230px]">
          <option value="">Support and renewals</option>
          {SERVICE_KINDS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[12.5px] text-muted">{items.length} agreements</span>
      </div>

      {isLoading ? (
        <div className="mt-5 flex flex-col gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16 rounded-control" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<LifeBuoy />}
          title="No agreements yet"
          description="Add a support retainer or a renewal such as a domain, server or hosting plan so nothing lapses unnoticed."
          action={
            <Button variant="primary" onClick={() => setForm({})}>
              <Plus />
              Add agreement
            </Button>
          }
        />
      ) : (
        <ul className="mt-5 divide-y divide-line rounded-card border border-line">
          {items.map((service) => (
            <li key={service.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
                {service.kind === 'support' ? <LifeBuoy className="size-4" /> : <CalendarClock className="size-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium">{service.name}</p>
                <p className="mt-0.5 text-[12px] text-faint">
                  {SERVICE_KINDS.find((option) => option.key === service.kind)?.label}
                  {service.clientName ? ` · ${service.clientName}` : ''}
                  {service.provider ? ` · ${service.provider}` : ''}
                  {` · ${moneyFromCents(service.amountCents, service.currency)} ${cycleLabel(service.cycle)}`}
                  {service.autoRenew ? ' · auto-renews' : ''}
                </p>
                {service.notes && <p className="mt-0.5 line-clamp-1 text-[11.5px] text-faint">{service.notes}</p>}
              </div>
              <div className="flex flex-col items-end gap-1">
                <RenewalNote service={service} />
                <Badge tone={statusTone[service.status]}>{statusLabel[service.status]}</Badge>
              </div>
              {service.status !== 'cancelled' && (
                <Button
                  size="sm"
                  disabled={renew.isPending}
                  onClick={() => {
                    if (!window.confirm(`Record a renewal for ${service.name}? This moves the next renewal date on by one ${cycleLabel(service.cycle)} cycle.`)) return
                    renew.mutate(service.id)
                  }}
                >
                  <RefreshCw />
                  Renew
                </Button>
              )}
              {service.status !== 'cancelled' && Number(service.amountCents) > 0 && (
                <Button
                  size="sm"
                  disabled={invoice.isPending}
                  onClick={() => {
                    if (!window.confirm(`Create a renewal invoice for ${service.name} for ${moneyFromCents(service.amountCents, service.currency)}?`)) return
                    invoice.mutate(service.id)
                  }}
                >
                  <Receipt />
                  Invoice
                </Button>
              )}
              <Button size="icon-sm" variant="ghost" aria-label="Edit agreement" onClick={() => setForm({ service })}>
                <Pencil />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Delete agreement"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Delete ${service.name}? This only removes it from the register.`)) remove.mutate(service.id)
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ServiceForm open={Boolean(form)} onClose={() => setForm(null)} initial={form?.service} />
    </div>
  )
}
