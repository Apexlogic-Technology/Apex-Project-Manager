import { FolderKanban, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { ProjectForm } from '../components/forms'
import { HealthBadge, PhaseBadge } from '../components/records'
import { Button, Card, EmptyState, Input, PageHeader, Select, Skeleton } from '../components/ui'
import { useProjects } from '../lib/api'
import { cx } from '../lib/cx'
import { money, moneyCompact, shortDate } from '../lib/format'
import { COMMERCIAL_MODELS, PROJECT_PHASES, PROJECT_STATUSES } from '../../shared/types'

export function Projects() {
  const [phase, setPhase] = useState('')
  const [status, setStatus] = useState('active')
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<string | undefined>()
  const { data, isLoading } = useProjects({ phase, status, q })
  const items = data?.items ?? []
  const active = items.filter((project) => project.status === 'active')
  const budgetTotals = active.reduce<Record<string, number>>((totals, project) => {
    totals[project.currency] = (totals[project.currency] ?? 0) + project.budget
    return totals
  }, {})
  const budgetSummary = Object.entries(budgetTotals).map(([currency, total]) => money(total, currency)).join(' + ')

  return (
    <div className="mx-auto max-w-[1240px] p-5 sm:p-8">
      <PageHeader
        title="Projects"
        subtitle={data ? `${items.length} shown${budgetSummary ? ` · ${budgetSummary} under active delivery` : ''}` : undefined}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New project
          </Button>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="relative min-w-[200px] flex-1 sm:max-w-[280px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects or clients" className="pl-9" />
        </span>
        <Select value={phase} onChange={(e) => setPhase(e.target.value)} className="w-[190px]">
          <option value="">All phases</option>
          {PROJECT_PHASES.map((p) => (
            <option key={p.key} value={p.key}>
              {p.number}. {p.label}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-[150px]">
          <option value="">Any status</option>
          {PROJECT_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>

      {isLoading && (
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[210px] rounded-card" />
          ))}
        </div>
      )}

      {data && items.length === 0 && (
        <EmptyState
          icon={<FolderKanban />}
          title="No projects match"
          description="Try another phase or status, or start a new engagement with its own backlog and document set."
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus />
              New project
            </Button>
          }
        />
      )}

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((project) => {
          const pct = project.budget ? Math.round((project.spent / project.budget) * 100) : 0
          const total = (project.openItems ?? 0) + (project.doneItems ?? 0)
          return (
            <Card key={project.id} className="group flex flex-col p-4 transition-[box-shadow] hover:shadow-pop">
              <Link to={`/projects/${project.id}`} className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-[7px] bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">{project.code}</span>
                  <HealthBadge health={project.health} />
                  <span className="ml-auto text-[11.5px] text-faint">{COMMERCIAL_MODELS.find((m) => m.key === project.commercialModel)?.label}</span>
                </div>
                <h2 className="mt-2.5 text-[15px] font-semibold tracking-tight">{project.name}</h2>
                <p className="mt-0.5 truncate text-[12.5px] text-muted">{project.clientName ?? 'Internal'} · {project.productOwner ?? 'No product owner'}</p>
                <p className="mt-2 line-clamp-2 min-h-[34px] text-[12.5px] leading-relaxed text-muted">{project.summary}</p>
                <div className="mt-3 flex items-center gap-2">
                  <PhaseBadge phase={project.phase} />
                  {project.targetDate && <span className="text-[11.5px] tabular-nums text-faint">to {shortDate(project.targetDate)}</span>}
                </div>
                <div className="mt-3">
                  <div className="flex items-baseline justify-between text-[12px]">
                    <span className="text-faint">
                      {moneyCompact(project.spent, project.currency)} of {moneyCompact(project.budget, project.currency)}
                    </span>
                    <span className={cx('tabular-nums', pct > 90 ? 'text-danger' : 'text-muted')}>{pct}%</span>
                  </div>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-[3px] bg-surface-2">
                    <span
                      className={cx('block h-full rounded-[3px]', project.health === 'red' ? 'bg-danger' : project.health === 'amber' ? 'bg-warning' : 'bg-success')}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </span>
                </div>
              </Link>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[12px] text-muted">
                <span>
                  {project.doneItems ?? 0}/{total} items done
                </span>
                <span className="tabular-nums">
                  {project.docsSigned ?? 0}/{project.docsTotal ?? 0} docs signed
                </span>
                <button type="button" onClick={() => setEditing(project.id)} className="text-[12px] text-faint hover:text-fg">
                  Edit
                </button>
              </div>
            </Card>
          )
        })}
      </div>

      <ProjectForm open={creating} onClose={() => setCreating(false)} />
      <ProjectForm
        open={Boolean(editing)}
        onClose={() => setEditing(undefined)}
        initial={items.find((project) => project.id === editing)}
      />
    </div>
  )
}
