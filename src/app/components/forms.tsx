import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'

import { api, useApiMutation, useClients, useProject, useProjects } from '../lib/api'
import { fromDateInput, toDateInput } from '../lib/format'
import {
  COMMERCIAL_MODELS,
  CURRENCIES,
  ITEM_STATUSES,
  ITEM_TYPES,
  MEETING_KINDS,
  PRIORITIES,
  PROJECT_HEALTH,
  PROJECT_PHASES,
  PROJECT_STATUSES,
  SERVICE_CYCLES,
  SERVICE_KINDS,
  SERVICE_STATUSES,
  type Client,
  type CommercialModel,
  type Currency,
  type ItemStatus,
  type ItemType,
  type Meeting,
  type MeetingKind,
  type Priority,
  type Project,
  type ProjectHealth,
  type ProjectPhase,
  type ProjectStatus,
  type Risk,
  type RiskKind,
  type RiskStatus,
  type ServiceAgreement,
  type ServiceCycle,
  type ServiceKind,
  type ServiceStatus,
  type Sprint,
  type SprintStatus,
  type WorkItem,
} from '../../shared/types'
import { Button, Dialog, Field, Input, Select, Textarea, useFieldId, useToast } from './ui'

// Each form works for create and edit: pass `initial` to edit.

function FieldInput(props: React.ComponentPropsWithoutRef<typeof Input>) {
  const id = useFieldId()
  return <Input id={id} {...props} />
}
function FieldSelect(props: React.ComponentPropsWithoutRef<typeof Select>) {
  const id = useFieldId()
  return <Select id={id} {...props} />
}
function FieldTextarea(props: React.ComponentPropsWithoutRef<typeof Textarea>) {
  const id = useFieldId()
  return <Textarea id={id} {...props} />
}

export function ProjectForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Project }) {
  const toast = useToast()
  const { data: clients } = useClients()
  const [form, setForm] = useState(() => blankProject(initial))
  useEffect(() => {
    if (open) setForm(blankProject(initial))
  }, [open, initial])

  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, budget: Number(input.budget) || 0, spent: Number(input.spent) || 0 }
      return initial ? api(`/projects/${initial.id}`, { method: 'PATCH', json: payload }) : api('/projects', { method: 'POST', json: payload })
    },
    ['projects', 'project', 'overview', 'clients', 'client'],
    {
      onSuccess: () => {
        toast(initial ? 'Project updated' : 'Project created')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit project' : 'New project'}
      width={620}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="project-form" loading={save.isPending}>
            {initial ? 'Save' : 'Create project'}
          </Button>
        </>
      }
    >
      <form
        id="project-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <Field label="Project name">
            <FieldInput required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Code">
            <FieldInput maxLength={8} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Client">
            <FieldSelect value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
              <option value="">Internal / none</option>
              {clients?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Commercial model">
            <FieldSelect value={form.commercialModel} onChange={(e) => setForm({ ...form, commercialModel: e.target.value as CommercialModel })}>
              {COMMERCIAL_MODELS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Phase">
            <FieldSelect value={form.phase} onChange={(e) => setForm({ ...form, phase: e.target.value as ProjectPhase })}>
              {PROJECT_PHASES.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.number}. {p.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Status">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Health">
            <FieldSelect value={form.health} onChange={(e) => setForm({ ...form, health: e.target.value as ProjectHealth })}>
              {PROJECT_HEALTH.map((h) => (
                <option key={h.key} value={h.key}>
                  {h.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Project currency">
            <FieldSelect value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}>
              {CURRENCIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label={`Fixed project cost (${CURRENCIES.find((c) => c.key === form.currency)?.symbol ?? 'GH₵'})`}>
            <FieldInput type="number" min={0} step="any" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
          </Field>
          <Field label={`Spent to date (${CURRENCIES.find((c) => c.key === form.currency)?.symbol ?? 'GH₵'})`}>
            <FieldInput type="number" min={0} step="any" value={form.spent} onChange={(e) => setForm({ ...form, spent: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start">
            <FieldInput type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="Target release">
            <FieldInput type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Product Owner (client)">
            <FieldInput value={form.productOwner} onChange={(e) => setForm({ ...form, productOwner: e.target.value })} />
          </Field>
          <Field label="Delivery lead">
            <FieldInput value={form.deliveryLead} onChange={(e) => setForm({ ...form, deliveryLead: e.target.value })} />
          </Field>
        </div>
        <Field label="Summary">
          <FieldTextarea value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} className="min-h-[72px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankProject(initial?: Project) {
  return {
    name: initial?.name ?? '',
    code: initial?.code ?? '',
    clientId: initial?.clientId ?? '',
    commercialModel: initial?.commercialModel ?? ('time_materials' as CommercialModel),
    currency: initial?.currency ?? ('GHS' as Currency),
    phase: initial?.phase ?? ('pre_engagement' as ProjectPhase),
    status: initial?.status ?? ('proposal' as ProjectStatus),
    health: initial?.health ?? ('green' as ProjectHealth),
    budget: initial ? String(initial.budget) : '',
    spent: initial ? String(initial.spent) : '',
    startDate: initial?.startDate ?? toDateInput(Date.now()),
    targetDate: initial?.targetDate ?? '',
    productOwner: initial?.productOwner ?? '',
    deliveryLead: initial?.deliveryLead ?? '',
    summary: initial?.summary ?? '',
  }
}

export function ClientForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Client }) {
  const toast = useToast()
  const [form, setForm] = useState(() => blankClient(initial))
  useEffect(() => {
    if (open) setForm(blankClient(initial))
  }, [open, initial])
  const save = useApiMutation(
    (input: typeof form) => (initial ? api(`/clients/${initial.id}`, { method: 'PATCH', json: input }) : api('/clients', { method: 'POST', json: input })),
    ['clients', 'client', 'overview'],
    {
      onSuccess: () => {
        toast(initial ? 'Client updated' : 'Client added')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit client' : 'New client'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="client-form" loading={save.isPending}>
            {initial ? 'Save' : 'Add client'}
          </Button>
        </>
      }
    >
      <form
        id="client-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <Field label="Name">
          <FieldInput required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Industry">
            <FieldInput value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
          </Field>
          <Field label="Website">
            <FieldInput placeholder="example.com" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Primary contact">
            <FieldInput value={form.primaryContact} onChange={(e) => setForm({ ...form, primaryContact: e.target.value })} />
          </Field>
          <Field label="Email">
            <FieldInput type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Location">
            <FieldInput value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </Field>
          <Field label="Relationship">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Client['status'] })}>
              <option value="prospect">Prospect</option>
              <option value="active">Active</option>
              <option value="past">Past</option>
            </FieldSelect>
          </Field>
        </div>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankClient(initial?: Client) {
  return {
    name: initial?.name ?? '',
    industry: initial?.industry ?? '',
    website: initial?.website ?? '',
    primaryContact: initial?.primaryContact ?? '',
    email: initial?.email ?? '',
    location: initial?.location ?? '',
    status: initial?.status ?? ('active' as Client['status']),
  }
}

export function WorkItemForm({
  open,
  onClose,
  initial,
  defaults,
}: {
  open: boolean
  onClose: () => void
  initial?: WorkItem
  defaults?: { projectId?: string; sprintId?: string | null; status?: ItemStatus }
}) {
  const toast = useToast()
  const { data: projects } = useProjects()
  const [form, setForm] = useState(() => blankItem(initial, defaults))
  useEffect(() => {
    if (open) setForm(blankItem(initial, defaults))
  }, [open, initial, defaults])
  const { data: projectData } = useProject(form.projectId || undefined)
  const sprints = projectData?.sprints ?? []

  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, projectId: input.projectId, sprintId: input.sprintId || null, points: Number(input.points) || 0 }
      return initial ? api(`/items/${initial.id}`, { method: 'PATCH', json: payload }) : api('/items', { method: 'POST', json: payload })
    },
    ['items', 'project', 'projects', 'overview', 'documents'],
    {
      onSuccess: () => {
        toast(initial ? 'Item updated' : 'Item added')
        onClose()
      },
    },
  )
  const remove = useApiMutation(
    () => api(`/items/${initial?.id}`, { method: 'DELETE' }),
    ['items', 'project', 'projects', 'overview', 'documents'],
    {
      onSuccess: () => {
        toast('Task deleted')
        onClose()
      },
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit backlog item' : 'New backlog item'}
      width={560}
      footer={
        <>
          {initial && (
            <Button
              variant="danger"
              onClick={() => {
                if (window.confirm(`Delete “${initial.title}”? This cannot be undone.`)) remove.mutate()
              }}
              loading={remove.isPending}
              disabled={save.isPending}
            >
              <Trash2 />
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="item-form" loading={save.isPending}>
            {initial ? 'Save' : 'Add item'}
          </Button>
        </>
      }
    >
      <form
        id="item-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Project">
            <FieldSelect
              required
              value={form.projectId}
              disabled={Boolean(initial)}
              onChange={(e) => setForm({ ...form, projectId: e.target.value, sprintId: '' })}
            >
              <option value="">Choose a project</option>
              {projects?.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Points">
            <FieldInput type="number" min={0} max={100} value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} />
          </Field>
        </div>
        <Field label="Title">
          <FieldInput required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="As a customer I can…" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Type">
            <FieldSelect value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ItemType })}>
              {ITEM_TYPES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Priority">
            <FieldSelect value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
              {PRIORITIES.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Status">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ItemStatus })}>
              {ITEM_STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sprint">
            <FieldSelect value={form.sprintId} onChange={(e) => setForm({ ...form, sprintId: e.target.value })}>
              <option value="">Backlog (no sprint)</option>
              {sprints.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Assignee">
            <FieldInput value={form.assignee} onChange={(e) => setForm({ ...form, assignee: e.target.value })} />
          </Field>
        </div>
        <Field label="Description">
          <FieldTextarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-[64px]" />
        </Field>
        <Field label="Acceptance criteria">
          <FieldTextarea value={form.acceptance} onChange={(e) => setForm({ ...form, acceptance: e.target.value })} className="min-h-[64px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
        {remove.error && <p className="text-[13px] text-danger">{remove.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankItem(initial?: WorkItem, defaults?: { projectId?: string; sprintId?: string | null; status?: ItemStatus }) {
  return {
    projectId: initial?.projectId ?? defaults?.projectId ?? '',
    sprintId: initial?.sprintId ?? defaults?.sprintId ?? '',
    type: initial?.type ?? ('story' as ItemType),
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    acceptance: initial?.acceptance ?? '',
    priority: initial?.priority ?? ('should' as Priority),
    points: initial ? String(initial.points) : '',
    status: initial?.status ?? defaults?.status ?? ('backlog' as ItemStatus),
    assignee: initial?.assignee ?? '',
  }
}

export function SprintForm({
  open,
  onClose,
  projectId,
  initial,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  initial?: Sprint
}) {
  const toast = useToast()
  const [form, setForm] = useState(() => blankSprint(initial))
  useEffect(() => {
    if (open) setForm(blankSprint(initial))
  }, [open, initial])
  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, projectId, capacity: Number(input.capacity) || 0 }
      return initial ? api(`/sprints/${initial.id}`, { method: 'PATCH', json: payload }) : api('/sprints', { method: 'POST', json: payload })
    },
    ['project', 'projects', 'overview'],
    {
      onSuccess: () => {
        toast(initial ? 'Sprint updated' : 'Sprint created')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit sprint' : 'New sprint'}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="sprint-form" loading={save.isPending}>
            {initial ? 'Save' : 'Create sprint'}
          </Button>
        </>
      }
    >
      <form
        id="sprint-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <div className="grid grid-cols-[1fr_130px] gap-3">
          <Field label="Name">
            <FieldInput value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Sprint 21" />
          </Field>
          <Field label="Status">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as SprintStatus })}>
              <option value="planned">Planned</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
            </FieldSelect>
          </Field>
        </div>
        <Field label="Sprint goal">
          <FieldTextarea value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} className="min-h-[64px]" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Start">
            <FieldInput type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="End">
            <FieldInput type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </Field>
          <Field label="Capacity (pts)">
            <FieldInput type="number" min={0} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
          </Field>
        </div>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankSprint(initial?: Sprint) {
  return {
    name: initial?.name ?? '',
    goal: initial?.goal ?? '',
    status: initial?.status ?? ('planned' as SprintStatus),
    startDate: initial?.startDate ?? toDateInput(Date.now()),
    endDate: initial?.endDate ?? toDateInput(Date.now() + 14 * 86_400_000),
    capacity: initial ? String(initial.capacity) : '40',
  }
}

export function RiskForm({
  open,
  onClose,
  initial,
  defaults,
}: {
  open: boolean
  onClose: () => void
  initial?: Risk
  defaults?: { projectId?: string }
}) {
  const toast = useToast()
  const { data: projects } = useProjects()
  const [form, setForm] = useState(() => blankRisk(initial, defaults))
  useEffect(() => {
    if (open) setForm(blankRisk(initial, defaults))
  }, [open, initial, defaults])
  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, likelihood: Number(input.likelihood), impact: Number(input.impact) }
      return initial ? api(`/risks/${initial.id}`, { method: 'PATCH', json: payload }) : api('/risks', { method: 'POST', json: payload })
    },
    ['risks', 'risk', 'project', 'overview'],
    {
      onSuccess: () => {
        toast(initial ? 'Register updated' : 'Risk logged')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit risk' : 'Log a risk or issue'}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="risk-form" loading={save.isPending}>
            {initial ? 'Save' : 'Log it'}
          </Button>
        </>
      }
    >
      <form
        id="risk-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <Field label="Title">
          <FieldInput required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Project">
            <FieldSelect required value={form.projectId} disabled={Boolean(initial)} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              <option value="">Choose a project</option>
              {projects?.items.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Kind">
            <FieldSelect value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as RiskKind })}>
              <option value="risk">Risk (may happen)</option>
              <option value="issue">Issue (already happened)</option>
            </FieldSelect>
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Likelihood">
            <FieldSelect value={form.likelihood} onChange={(e) => setForm({ ...form, likelihood: e.target.value })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} — {['rare', 'unlikely', 'possible', 'likely', 'almost certain'][n - 1]}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Impact">
            <FieldSelect value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} — {['minor', 'low', 'moderate', 'high', 'severe'][n - 1]}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Status">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as RiskStatus })}>
              <option value="open">Open</option>
              <option value="mitigating">Mitigating</option>
              <option value="closed">Closed</option>
            </FieldSelect>
          </Field>
        </div>
        <Field label="Owner">
          <FieldInput value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
        </Field>
        <Field label="Mitigation or resolution">
          <FieldTextarea value={form.mitigation} onChange={(e) => setForm({ ...form, mitigation: e.target.value })} className="min-h-[72px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankRisk(initial?: Risk, defaults?: { projectId?: string }) {
  return {
    projectId: initial?.projectId ?? defaults?.projectId ?? '',
    title: initial?.title ?? '',
    kind: initial?.kind ?? ('risk' as RiskKind),
    likelihood: String(initial?.likelihood ?? 3),
    impact: String(initial?.impact ?? 3),
    status: initial?.status ?? ('open' as RiskStatus),
    owner: initial?.owner ?? '',
    mitigation: initial?.mitigation ?? '',
  }
}

export function MeetingForm({
  open,
  onClose,
  projectId,
  initial,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  initial?: Meeting
}) {
  const toast = useToast()
  const [form, setForm] = useState(() => blankMeeting(initial))
  useEffect(() => {
    if (open) setForm(blankMeeting(initial))
  }, [open, initial])
  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, projectId, heldAt: fromDateInput(input.date) ?? Date.now() }
      return initial ? api(`/meetings/${initial.id}`, { method: 'PATCH', json: payload }) : api('/meetings', { method: 'POST', json: payload })
    },
    ['project', 'meetings'],
    {
      onSuccess: () => {
        toast(initial ? 'Minutes updated' : 'Ceremony logged')
        onClose()
      },
    },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit minutes' : 'Log a ceremony'}
      width={560}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="meeting-form" loading={save.isPending}>
            {initial ? 'Save' : 'Log it'}
          </Button>
        </>
      }
    >
      <form
        id="meeting-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <Field label="Title">
          <FieldInput required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Sprint 21 review" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind">
            <FieldSelect value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as MeetingKind })}>
              {MEETING_KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Held on">
            <FieldInput type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
        </div>
        <Field label="Attendees">
          <FieldInput value={form.attendees} onChange={(e) => setForm({ ...form, attendees: e.target.value })} placeholder="Names, comma separated" />
        </Field>
        <Field label="Notes and decisions">
          <FieldTextarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-[120px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankMeeting(initial?: Meeting) {
  return {
    title: initial?.title ?? '',
    kind: initial?.kind ?? ('status' as MeetingKind),
    date: toDateInput(initial?.heldAt ?? Date.now()),
    attendees: initial?.attendees ?? '',
    notes: initial?.notes ?? '',
  }
}

export function ServiceForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: ServiceAgreement }) {
  const toast = useToast()
  const { data: clients } = useClients()
  const [form, setForm] = useState(() => blankService(initial))
  useEffect(() => {
    if (open) setForm(blankService(initial))
  }, [open, initial])

  const save = useApiMutation(
    (input: typeof form) => {
      const payload = { ...input, amountCents: Math.round(Number(input.amount) * 100) || 0 }
      return initial
        ? api(`/services/${initial.id}`, { method: 'PATCH', json: payload })
        : api('/services', { method: 'POST', json: payload })
    },
    ['services', 'overview'],
    {
      onSuccess: () => {
        toast(initial ? 'Agreement updated' : 'Agreement added')
        onClose()
      },
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit agreement' : 'New agreement'}
      width={620}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="service-form" loading={save.isPending}>
            {initial ? 'Save' : 'Add agreement'}
          </Button>
        </>
      }
    >
      <form
        id="service-form"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(form)
        }}
        className="grid gap-4"
      >
        <div className="grid grid-cols-[1fr_1fr] gap-3">
          <Field label="Kind">
            <FieldSelect value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ServiceKind })}>
              {SERVICE_KINDS.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Client">
            <FieldSelect value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
              <option value="">Internal / none</option>
              {clients?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <Field label={form.kind === 'renewal' ? 'What is being renewed' : 'Agreement name'}>
          <FieldInput
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder={form.kind === 'renewal' ? 'deliverystudio.com domain' : 'Support retainer — 20 hours a month'}
          />
        </Field>
        <Field label={form.kind === 'renewal' ? 'Registrar, host or vendor' : 'Support provider'}> 
          <FieldInput value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} placeholder={form.kind === 'renewal' ? 'Namecheap, Hetzner, Cloudflare' : 'Internal team'} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Currency">
            <FieldSelect value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}>
              {CURRENCIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.key}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <Field label="Amount">
            <FieldInput type="number" min={0} step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="e.g. 350.00" />
          </Field>
          <Field label="Billing cycle">
            <FieldSelect value={form.cycle} onChange={(e) => setForm({ ...form, cycle: e.target.value as ServiceCycle })}>
              {SERVICE_CYCLES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Started">
            <FieldInput type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
          </Field>
          <Field label="Next renewal">
            <FieldInput type="date" value={form.nextRenewal} onChange={(e) => setForm({ ...form, nextRenewal: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Status">
            <FieldSelect value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ServiceStatus })}>
              {SERVICE_STATUSES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </FieldSelect>
          </Field>
          <label className="flex items-end gap-2 pb-2 text-[12.5px] text-muted">
            <input type="checkbox" checked={form.autoRenew} onChange={(e) => setForm({ ...form, autoRenew: e.target.checked })} />
            Renews automatically
          </label>
        </div>
        <Field label="Notes">
          <FieldTextarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-[72px]" />
        </Field>
        {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
      </form>
    </Dialog>
  )
}

function blankService(initial?: ServiceAgreement) {
  return {
    kind: initial?.kind ?? ('support' as ServiceKind),
    clientId: initial?.clientId ?? '',
    name: initial?.name ?? '',
    provider: initial?.provider ?? '',
    amount: initial ? String(initial.amountCents / 100) : '',
    currency: initial?.currency ?? ('GHS' as Currency),
    cycle: initial?.cycle ?? ('monthly' as ServiceCycle),
    startDate: initial?.startDate ?? '',
    nextRenewal: initial?.nextRenewal ?? '',
    status: initial?.status ?? ('active' as ServiceStatus),
    autoRenew: initial?.autoRenew ?? false,
    notes: initial?.notes ?? '',
  }
}

export type { WorkItem }
