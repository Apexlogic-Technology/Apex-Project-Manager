import { Pencil, Plus, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { RiskForm } from '../components/forms'
import { Badge, Button, EmptyState, PageHeader, Select, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, useProjects, useRisks } from '../lib/api'
import { cx } from '../lib/cx'
import { relativeTime } from '../lib/format'
import { riskScore, type Risk } from '../../shared/types'

const exposure = (risk: Risk) => (riskScore(risk) >= 16 ? 'danger' : riskScore(risk) >= 9 ? 'warning' : 'neutral')
const statusTone = { open: 'warning', mitigating: 'info', closed: 'success' } as const
const statusLabel = { open: 'Open', mitigating: 'Mitigating', closed: 'Closed' } as const

export function Risks() {
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [projectId, setProjectId] = useState('')
  const [form, setForm] = useState<{ risk?: Risk } | null>(null)
  const { data: projects } = useProjects({})
  const { data, isLoading } = useRisks(projectId || undefined)
  const close = useApiMutation((id: string) => api(`/risks/${id}`, { method: 'PATCH', json: { status: 'closed' } }), ['risks', 'project', 'overview'], {
    onSuccess: () => toast('Risk closed'),
  })

  const items = (data?.items ?? []).filter((risk) => !status || risk.status === status)
  const open = items.filter((risk) => risk.status !== 'closed')

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader
        title="Risks & issues"
        subtitle={data ? `${open.length} open across the portfolio` : undefined}
        actions={
          <Button variant="primary" onClick={() => setForm({})}>
            <Plus />
            Log risk
          </Button>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-[260px]">
          <option value="">All projects</option>
          {projects?.items.map((project) => (
            <option key={project.id} value={project.id}>
              {project.code} · {project.name}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-[160px]">
          <option value="">Any status</option>
          <option value="open">Open</option>
          <option value="mitigating">Mitigating</option>
          <option value="closed">Closed</option>
        </Select>
        <span className="ml-auto text-[12.5px] text-muted">{items.length} records</span>
      </div>

      {isLoading ? (
        <div className="mt-5 flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-control" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ShieldAlert />}
          title="Nothing on the register"
          description="Log delivery, technical and commercial risks before they turn into issues the client hears about first."
          action={
            <Button variant="primary" onClick={() => setForm({})}>
              <Plus />
              Log risk
            </Button>
          }
        />
      ) : (
        <ul className="mt-5 divide-y divide-line rounded-card border border-line">
          {items.map((risk) => (
            <li key={risk.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <span
                className={cx(
                  'mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] text-[12px] font-semibold tabular-nums',
                  riskScore(risk) >= 16 ? 'bg-danger-soft text-danger' : riskScore(risk) >= 9 ? 'bg-warning-soft text-warning' : 'bg-surface-2 text-muted',
                )}
                title={`Likelihood ${risk.likelihood} × impact ${risk.impact}`}
              >
                {riskScore(risk)}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cx('text-[13.5px] font-medium', risk.status === 'closed' && 'text-faint line-through')}>{risk.title}</p>
                <p className="mt-0.5 text-[12px] text-faint">
                  <Link to={`/projects/${risk.projectId}`} className="hover:underline">
                    {risk.projectName}
                  </Link>
                  {' · '}
                  {risk.kind === 'issue' ? 'Issue' : 'Risk'} · owner {risk.owner ?? 'unassigned'} · L{risk.likelihood}/I{risk.impact}
                  {risk.mitigation ? ` · ${risk.mitigation}` : ''} · updated {relativeTime(risk.updatedAt)}
                </p>
              </div>
              <Badge tone={exposure(risk)}>Exposure {riskScore(risk)}</Badge>
              <Badge tone={statusTone[risk.status]}>{statusLabel[risk.status]}</Badge>
              {risk.status !== 'closed' && (
                <Button size="sm" variant="ghost" onClick={() => close.mutate(risk.id)} loading={close.isPending}>
                  Close
                </Button>
              )}
              <Button size="icon-sm" variant="ghost" aria-label="Edit risk" onClick={() => setForm({ risk })}>
                <Pencil />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <RiskForm
        open={Boolean(form)}
        onClose={() => setForm(null)}
        initial={form?.risk}
        defaults={{ projectId: form?.risk?.projectId ?? (projectId || projects?.items[0]?.id) }}
      />
    </div>
  )
}
