import { Building2, Mail, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { ClientForm } from '../components/forms'
import { DocumentBadge, HealthBadge, PhaseBadge } from '../components/records'
import { Badge, Button, Card, ConfirmDialog, Drawer, EmptyState, Input, PageHeader, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useClient, useClients } from '../lib/api'
import { money, moneyCompact, relativeTime } from '../lib/format'
import type { Client } from '../../shared/types'

export function Clients() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('client')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const { data, isLoading } = useClients(q)
  const items = data?.items ?? []

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader
        title="Clients"
        subtitle="The organisations behind every engagement, with what they have in delivery."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New client
          </Button>
        }
      />

      <div className="mt-5 max-w-[300px]">
        <span className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" className="pl-9" />
        </span>
      </div>

      {isLoading && (
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[130px] rounded-card" />
          ))}
        </div>
      )}

      {data && items.length === 0 && (
        <EmptyState
          icon={<Building2 />}
          title="No clients yet"
          description="Add the organisations you deliver for; projects, documents and risks roll up to them."
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus />
              New client
            </Button>
          }
        />
      )}

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        {items.map((client) => (
          <Card key={client.id} className="p-4">
            <button type="button" onClick={() => setParams({ client: client.id })} className="w-full text-left">
              <div className="flex items-start gap-3">
                <span
                  className="grid size-10 shrink-0 place-items-center rounded-tile text-[15px] font-semibold"
                  style={{ background: `hsl(${client.hue} 55% 94%)`, color: `hsl(${client.hue} 50% 38%)` }}
                >
                  {client.name.trim()[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[14.5px] font-semibold">{client.name}</span>
                    <Badge tone={client.status === 'active' ? 'success' : client.status === 'prospect' ? 'info' : 'neutral'}>{client.status}</Badge>
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-muted">
                    {client.industry ?? 'Industry not set'}
                    {client.location ? ` · ${client.location}` : ''}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-faint">
                    <span>
                      {client.activeCount ?? 0} active of {client.projectCount ?? 0} projects
                    </span>
                    <span className="tabular-nums">{moneyCompact(client.contractValue ?? 0)} contracted</span>
                  </span>
                </span>
              </div>
            </button>
          </Card>
        ))}
      </div>

      <ClientForm open={creating} onClose={() => setCreating(false)} />
      <ClientDrawer id={selected} onClose={() => setParams({})} />
    </div>
  )
}

function ClientDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const toast = useToast()
  const { data, isLoading } = useClient(id)
  const [editing, setEditing] = useState<Client | undefined>()
  const [deleting, setDeleting] = useState(false)
  const remove = useApiMutation(() => api(`/clients/${id}`, { method: 'DELETE' }), ['clients', 'client', 'projects', 'overview'], {
    onSuccess: () => {
      setDeleting(false)
      onClose()
      toast('Client removed')
    },
  })
  const client = data?.client

  return (
    <>
      <Drawer
        open={Boolean(id)}
        onClose={onClose}
        title={client?.name ?? 'Client'}
        width={600}
        header={
          client && (
            <div className="flex min-w-0 items-center gap-2">
              <Badge tone={client.status === 'active' ? 'success' : client.status === 'prospect' ? 'info' : 'neutral'}>{client.status}</Badge>
              <span className="truncate text-[13px] text-muted">{client.industry ?? 'Client'}</span>
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" aria-label="Edit client" onClick={() => setEditing(client)}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Delete client" onClick={() => setDeleting(true)}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          )
        }
      >
        {isLoading && <div className="p-5"><Skeleton className="h-64" /></div>}
        {client && (
          <div className="flex flex-col gap-5 p-5">
            <div>
              <h2 className="text-[20px] font-semibold tracking-tight">{client.name}</h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-muted">
                {client.website && <span>{client.website}</span>}
                {client.location && <span>{client.location}</span>}
                {client.email && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="size-3.5 text-faint" />
                    {client.email}
                  </span>
                )}
              </p>
              <p className="mt-2 text-[13px] text-muted">
                Primary contact: <span className="font-medium text-fg">{client.primaryContact ?? 'Not set'}</span>
              </p>
              <p className="mt-1 text-[12.5px] text-faint">
                {client.projectCount ?? 0} projects · {money(client.contractValue ?? 0)} contracted
              </p>
            </div>

            <div>
              <h3 className="text-[13px] font-semibold">Projects</h3>
              <ul className="mt-2 divide-y divide-line rounded-control border border-line">
                {(data?.projects ?? []).map((project) => (
                  <li key={project.id}>
                    <Link to={`/projects/${project.id}`} onClick={onClose} className="flex flex-wrap items-center gap-2 px-3 py-2.5 hover:bg-surface-2/60">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium">{project.name}</span>
                        <span className="block truncate text-[11.5px] text-faint">
                          {project.code} · {moneyCompact(project.spent, project.currency)} of {moneyCompact(project.budget, project.currency)} spent
                        </span>
                      </span>
                      <PhaseBadge phase={project.phase} />
                      <HealthBadge health={project.health} />
                    </Link>
                  </li>
                ))}
                {(data?.projects.length ?? 0) === 0 && <li className="px-3 py-6 text-center text-[12.5px] text-faint">No projects yet</li>}
              </ul>
            </div>

            <div>
              <h3 className="text-[13px] font-semibold">Recent documents</h3>
              <ul className="mt-2 flex flex-col gap-1.5">
                {(data?.documents ?? []).map((doc) => (
                  <li key={doc.id} className="flex items-center gap-2 rounded-control border border-line px-3 py-2">
                    <Link to={`/documents?doc=${doc.id}`} onClick={onClose} className="min-w-0 flex-1 truncate text-[13px] hover:underline">
                      {doc.title}
                    </Link>
                    <span className="shrink-0 text-[11.5px] text-faint">{relativeTime(doc.updatedAt)}</span>
                    <DocumentBadge status={doc.status} />
                  </li>
                ))}
                {(data?.documents.length ?? 0) === 0 && <li className="py-3 text-center text-[12.5px] text-faint">Nothing shared yet</li>}
              </ul>
            </div>
          </div>
        )}
      </Drawer>
      <ClientForm open={Boolean(editing)} onClose={() => setEditing(undefined)} initial={editing} />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Remove this client?"
        description="Projects stay, but nothing will point at this client any more."
        confirmLabel="Remove client"
      />
    </>
  )
}
