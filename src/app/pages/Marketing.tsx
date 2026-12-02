import { Megaphone, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, EmptyState, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useServices } from '../lib/api'
import { moneyFromCents } from '../lib/format'
import {
  DELIVERABLE_CATEGORIES,
  DELIVERABLE_STATUSES,
  SERVICE_KINDS,
  type ServiceAgreement,
  type ServiceDeliverable,
} from '../../shared/types'

export function Marketing() {
  const toast = useToast()
  const { data, isLoading } = useServices()
  const [selected, setSelected] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('campaign')
  const [dueDate, setDueDate] = useState('')

  const items = (data?.items ?? []).filter((s: ServiceAgreement) => s.kind === 'marketing' || s.kind === 'maintenance')

  const addDeliverable = useApiMutation(
    ({ serviceId }: { serviceId: string }) =>
      api(`/services/${serviceId}/deliverables`, { method: 'POST', json: { title, category, dueDate: dueDate || null } }),
    ['services'],
    { onSuccess: () => { toast('Deliverable added'); setTitle(''); setDueDate('') }, onError: (e) => toast(e.message, 'danger') },
  )
  const toggleDeliverable = useApiMutation(
    ({ serviceId, deliverableId, status }: { serviceId: string; deliverableId: string; status: string }) =>
      api(`/services/${serviceId}/deliverables/${deliverableId}`, { method: 'PATCH', json: { status } }),
    ['services'],
    { onError: (e) => toast(e.message, 'danger') },
  )
  const removeDeliverable = useApiMutation(
    ({ serviceId, deliverableId }: { serviceId: string; deliverableId: string }) =>
      api(`/services/${serviceId}/deliverables/${deliverableId}`, { method: 'DELETE' }),
    ['services'],
    { onSuccess: () => toast('Deliverable removed') },
  )
  const subscribe = useApiMutation(
    (serviceId: string) => api<{ authorizationUrl: string | null; sent: boolean }>(`/services/${serviceId}/subscribe`, { method: 'POST' }),
    ['services'],
    {
      onSuccess: (result) => {
        if (result.authorizationUrl) window.open(result.authorizationUrl, '_blank')
        else toast('Subscription created')
      },
      onError: (e) => toast(e.message, 'danger'),
    },
  )

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader title="Marketing & maintenance" subtitle="Retainers, deliverable checklists and auto-charge for marketing and maintenance clients." />
      {isLoading ? (
        <div className="mt-5 flex flex-col gap-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-control" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Megaphone />} title="No marketing or maintenance agreements" description="Create a service agreement with kind Marketing or Maintenance in Support & renewals, then manage its deliverables here." />
      ) : (
        <ul className="mt-5 flex flex-col gap-4">
          {items.map((service: ServiceAgreement) => {
            const deliverables: ServiceDeliverable[] = service.deliverables ?? []
            const done = deliverables.filter((d) => d.status === 'done').length
            return (
              <li key={service.id} className="rounded-card border border-line bg-bg p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold">{service.name}</p>
                    <p className="text-[12px] text-faint">
                      {SERVICE_KINDS.find((k) => k.key === service.kind)?.label}
                      {service.clientName ? ` · ${service.clientName}` : ''}
                      {` · ${moneyFromCents(service.amountCents, service.currency)} ${service.cycle}`}
                      {service.planCode ? ' · subscribed' : ''}
                    </p>
                  </div>
                  <Badge tone="neutral">{done}/{deliverables.length} done</Badge>
                  {service.status !== 'cancelled' && Number(service.amountCents) > 0 && (
                    <Button size="sm" disabled={subscribe.isPending} onClick={() => subscribe.mutate(service.id)}>
                      {service.planCode ? 'Manage subscription' : 'Auto-charge client'}
                    </Button>
                  )}
                </div>

                <ul className="mt-3 divide-y divide-line">
                  {deliverables.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 py-2">
                      <Select value={d.status} onChange={(e) => toggleDeliverable.mutate({ serviceId: service.id, deliverableId: d.id, status: e.target.value })} className="w-[140px]">
                        {DELIVERABLE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </Select>
                      <span className="flex-1 text-[13px]">{d.title}</span>
                      {d.dueDate && <span className="text-[11.5px] text-faint">{d.dueDate}</span>}
                      <Badge tone="neutral">{DELIVERABLE_CATEGORIES.find((c) => c.key === d.category)?.label}</Badge>
                      <Button size="icon-sm" variant="ghost" aria-label="Delete deliverable" onClick={() => removeDeliverable.mutate({ serviceId: service.id, deliverableId: d.id })}>
                        <Trash2 />
                      </Button>
                    </li>
                  ))}
                </ul>

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <input className="rounded-control border border-line bg-bg px-3 py-2 text-[13px]" placeholder="Deliverable title" value={selected === service.id ? title : ''} onChange={(e) => { setSelected(service.id); setTitle(e.target.value) }} />
                  <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-[150px]">
                    {DELIVERABLE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </Select>
                  <input type="date" className="rounded-control border border-line bg-bg px-3 py-2 text-[13px]" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                  <Button size="sm" disabled={addDeliverable.isPending || !title} onClick={() => { setSelected(service.id); addDeliverable.mutate({ serviceId: service.id }) }}>
                    <Plus /> Add
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}