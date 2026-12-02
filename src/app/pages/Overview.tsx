import { ArrowUpRight, CalendarClock, ClipboardList, FileText, FolderKanban, ShieldAlert, Wallet } from 'lucide-react'
import { Link } from 'react-router'

import { AreaChart } from '../components/charts'
import { DocumentBadge, HealthBadge } from '../components/records'
import { Badge, Card, PageHeader, Skeleton } from '../components/ui'
import { useMe, useOverview } from '../lib/api'
import { cx } from '../lib/cx'
import { money, moneyCompact, relativeTime, shortDate } from '../lib/format'
import { phaseMeta, riskScore } from '../../shared/types'

export function Overview() {
  const { data, isLoading } = useOverview()
  const { data: me } = useMe()

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const first = me?.user.name?.split(' ')[0]
  const burnPct = data && data.kpis.budgetTotal ? Math.round((data.kpis.budgetSpent / data.kpis.budgetTotal) * 100) : 0

  const kpis = data
    ? [
        {
          label: 'Active projects',
          value: String(data.kpis.activeProjects),
          hint: data.kpis.atRisk ? `${data.kpis.atRisk} need attention` : 'all on track',
          tone: data.kpis.atRisk ? 'text-warning' : 'text-muted',
        },
        { label: 'Budget burn', value: moneyCompact(data.kpis.budgetSpent), hint: `${burnPct}% of ${moneyCompact(data.kpis.budgetTotal)}`, tone: 'text-muted' },
        { label: 'Points this sprint', value: String(data.kpis.doneThisSprint), hint: `${data.kpis.openItems} open backlog items`, tone: 'text-muted' },
        {
          label: 'Gates awaiting sign-off',
          value: String(data.kpis.pendingSignoff),
          hint: `${data.kpis.openRisks} open risks`,
          tone: data.kpis.pendingSignoff ? 'text-warning' : 'text-muted',
        },
      ]
    : []

  return (
    <div className="mx-auto max-w-[1200px] p-5 sm:p-8">
      <PageHeader
        title={`${greeting}${first ? `, ${first}` : ''}`}
        subtitle="Portfolio health, what each engagement owes the client, and what needs a decision."
        actions={
          <Link to="/projects" className="inline-flex h-9 items-center gap-1.5 rounded-control bg-fg px-3.5 text-[13.5px] font-medium text-white transition-colors hover:bg-[#26262c]">
            <FolderKanban className="size-4" />
            All projects
          </Link>
        }
      />

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading
          ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-card" />)
          : kpis.map((kpi) => (
              <Card key={kpi.label} className="flex h-[104px] flex-col justify-between p-4">
                <p className="text-[13px] text-muted">{kpi.label}</p>
                <div>
                  <p className="text-[24px] font-semibold tracking-[-0.02em] tabular-nums">{kpi.value}</p>
                  <p className={cx('mt-0.5 text-[12px]', kpi.tone)}>{kpi.hint}</p>
                </div>
              </Card>
            ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Sprint velocity</h2>
            <span className="text-[12.5px] text-faint">Completed points, last sprints</span>
          </div>
          <div className="mt-4">
            {data && data.velocity.length > 0 ? (
              <AreaChart data={data.velocity} format={(v) => String(v)} suffix=" pts" />
            ) : (
              <p className="py-10 text-center text-[13px] text-muted">No completed sprints yet</p>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">By phase</h2>
            <Link to="/projects" className="text-[12.5px] text-muted hover:text-fg">
              Portfolio
            </Link>
          </div>
          <ul className="mt-4 flex flex-col gap-2.5">
            {(data?.phases ?? []).map((phase) => {
              const max = Math.max(1, ...(data?.phases ?? []).map((p) => p.count))
              return (
                <li key={phase.phase} className="grid grid-cols-[104px_1fr_20px] items-center gap-2 text-[12.5px]">
                  <span className="truncate text-muted">
                    {phaseMeta(phase.phase).number}. {phaseMeta(phase.phase).label}
                  </span>
                  <span className="h-2 overflow-hidden rounded-[4px] bg-surface-2">
                    <span className="block h-full rounded-[4px] bg-accent/70" style={{ width: `${(phase.count / max) * 100}%` }} />
                  </span>
                  <span className="text-right tabular-nums text-muted">{phase.count}</span>
                </li>
              )
            })}
            {data && data.phases.every((p) => p.count === 0) && <li className="py-6 text-center text-[13px] text-muted">No projects yet</li>}
          </ul>
        </Card>
      </div>

      {data && (
        <Card className="mt-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Recurring revenue</h2>
            <Link to="/services" className="text-[12.5px] text-muted hover:text-fg">
              Support &amp; renewals
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Monthly recurring', value: moneyCompact(data.recurring.mrr), hint: 'Normalised from every active agreement', tone: 'text-faint' },
              { label: 'Annual recurring', value: moneyCompact(data.recurring.arr), hint: 'Twelve months of the same value', tone: 'text-faint' },
              {
                label: 'Active agreements',
                value: String(data.recurring.activeSupport + data.recurring.activeRenewals),
                hint: `${data.recurring.activeSupport} support · ${data.recurring.activeRenewals} renewals`,
                tone: 'text-faint',
              },
              {
                label: 'Renewals due soon',
                value: String(data.recurring.dueSoon),
                hint: 'Within the next 30 days',
                tone: data.recurring.dueSoon ? 'text-warning' : 'text-muted',
              },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-[12px] text-muted">{item.label}</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums">{item.value}</p>
                <p className={cx('mt-0.5 text-[11.5px]', item.tone)}>{item.hint}</p>
              </div>
            ))}
          </div>
          <div className="mt-4">
            {data.recurring.revenue.some((month) => month.value > 0) ? (
              <AreaChart data={data.recurring.revenue} format={(value) => moneyCompact(value)} suffix=" paid" />
            ) : (
              <p className="py-6 text-center text-[13px] text-muted">No paid invoices in the last six months</p>
            )}
          </div>
        </Card>
      )}

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Needs attention</h2>
            <span className="text-[12.5px] text-faint">At risk or off track</span>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {data?.attention.map((project) => (
              <li key={project.id} className="flex items-center gap-3 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
                  <FolderKanban className="size-4" />
                </span>
                <Link to={`/projects/${project.id}`} className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{project.name}</span>
                  <span className="block truncate text-[12.5px] text-faint">
                    {project.clientName ?? 'Internal'} · {project.openRisks ?? 0} open risks
                  </span>
                </Link>
                <HealthBadge health={project.health} />
              </li>
            ))}
            {data && data.attention.length === 0 && (
              <li className="flex items-center gap-2 py-8 text-[13px] text-muted">
                <ShieldAlert className="size-4 text-success" />
                Every active project is on track.
              </li>
            )}
          </ul>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Latest document updates</h2>
            <Link to="/documents" className="text-[12.5px] text-muted hover:text-fg">
              Library
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {data?.recentDocs.map((doc) => (
              <li key={doc.id} className="flex items-center gap-3 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
                  <FileText className="size-4" />
                </span>
                <Link to={`/documents?doc=${doc.id}`} className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{doc.title}</span>
                  <span className="block truncate text-[12.5px] text-faint">
                    {doc.projectName} · updated {relativeTime(doc.updatedAt)}
                  </span>
                </Link>
                <DocumentBadge status={doc.status} />
              </li>
            ))}
            {data && data.recentDocs.length === 0 && <li className="py-8 text-center text-[13px] text-muted">No documents yet</li>}
          </ul>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Budget by project</h2>
            <span className="text-[12.5px] text-faint">Spent against approved budget</span>
          </div>
          <ul className="mt-4 flex flex-col gap-4">
            {data?.budgetByProject.map((project) => {
              const pct = project.budget ? Math.round((project.spent / project.budget) * 100) : 0
              return (
                <li key={project.id}>
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <Link to={`/projects/${project.id}`} className="min-w-0 truncate font-medium hover:underline">
                      {project.name}
                    </Link>
                    <span className="shrink-0 tabular-nums text-muted">
                      {money(project.spent, project.currency)} <span className="text-faint">/ {moneyCompact(project.budget, project.currency)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="h-2 flex-1 overflow-hidden rounded-[4px] bg-surface-2">
                      <span
                        className={cx('block h-full rounded-[4px]', project.health === 'red' ? 'bg-danger' : project.health === 'amber' ? 'bg-warning' : 'bg-success')}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </span>
                    <span className="w-9 text-right text-[12px] tabular-nums text-faint">{pct}%</span>
                  </div>
                </li>
              )
            })}
            {data && data.budgetByProject.length === 0 && <li className="py-6 text-center text-[13px] text-muted">No budgeted projects yet</li>}
          </ul>
        </Card>

        <div className="flex flex-col gap-3">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold">Upcoming</h2>
              <CalendarClock className="size-4 text-faint" />
            </div>
            <ul className="mt-3 flex flex-col gap-3">
              {data?.milestones.map((milestone) => (
                <li key={milestone.id} className="flex items-start gap-3">
                  <span className="mt-1 w-12 shrink-0 text-[12px] font-medium tabular-nums text-muted">{shortDate(milestone.date)}</span>
                  <span className="min-w-0 flex-1">
                    <Link to={`/projects/${milestone.projectId}`} className="block truncate text-[13px] font-medium hover:underline">
                      {milestone.label}
                    </Link>
                    <span className="block truncate text-[12px] text-faint">{milestone.projectName}</span>
                  </span>
                </li>
              ))}
              {data && data.milestones.length === 0 && <li className="py-4 text-center text-[13px] text-muted">Nothing scheduled</li>}
            </ul>
          </Card>

          <Card className="flex-1 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold">Open risks</h2>
              <Link to="/risks" className="text-[12.5px] text-muted hover:text-fg">
                Register
              </Link>
            </div>
            <ul className="mt-3 flex flex-col gap-2.5">
              {data?.risks.map((risk) => (
                <li key={risk.id} className="flex items-start gap-2">
                  <Badge tone={riskScore(risk) >= 16 ? 'danger' : riskScore(risk) >= 9 ? 'warning' : 'neutral'}>{riskScore(risk)}</Badge>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">{risk.title}</span>
                    <span className="block truncate text-[12px] text-faint">{risk.projectName}</span>
                  </span>
                </li>
              ))}
              {data && data.risks.length === 0 && <li className="py-4 text-center text-[13px] text-muted">No open risks</li>}
            </ul>
          </Card>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Backlog items in flight', value: data?.kpis.openItems ?? 0, icon: ClipboardList, to: '/board' },
          { label: 'Budget committed', value: money(data?.kpis.budgetTotal ?? 0), icon: Wallet, to: '/projects' },
          { label: 'Open risks & issues', value: data?.kpis.openRisks ?? 0, icon: ShieldAlert, to: '/risks' },
          { label: 'Documents to sign', value: data?.kpis.pendingSignoff ?? 0, icon: FileText, to: '/documents' },
        ].map(({ label, value, icon: Icon, to }) => (
          <Link key={label} to={to} className="group flex items-center gap-3 rounded-card border border-line bg-surface p-4 transition-colors hover:bg-surface-2/60">
            <span className="grid size-9 place-items-center rounded-[10px] bg-surface-2 text-muted">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] text-muted">{label}</span>
              <span className="block text-[16px] font-semibold tabular-nums">{value}</span>
            </span>
            <ArrowUpRight className="size-4 text-faint transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </div>
  )
}
