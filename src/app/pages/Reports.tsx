import { useQuery } from '@tanstack/react-query'

import { PageHeader, Skeleton } from '../components/ui'
import { api } from '../lib/api'
import { moneyFromCents } from '../lib/format'
import type { MoneyReport, MoneyReportProject, MoneyReportPerson } from '../../shared/types'

export function Reports() {
  const { data, isLoading } = useQuery({ queryKey: ['reports-money'], queryFn: () => api<MoneyReport>('/reports/money') })
  const projects: MoneyReportProject[] = data?.projects ?? []
  const people: MoneyReportPerson[] = data?.people ?? []
  const aging = data?.aging

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader title="Reports" subtitle="Profitability by project and person, plus invoice aging." />
      <section className="mt-6">
        <h2 className="text-[14px] font-semibold">Projects</h2>
        {isLoading ? (
          <div className="mt-3 flex flex-col gap-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-control" />)}</div>
        ) : projects.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-faint">No projects yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-card border border-line">
            <table className="w-full text-[12.5px]">
              <thead className="bg-surface-2 text-left">
                <tr>
                  <th className="px-3 py-2">Project</th>
                  <th className="px-3 py-2">Client</th>
                  <th className="px-3 py-2 text-right">Budget</th>
                  <th className="px-3 py-2 text-right">Spent</th>
                  <th className="px-3 py-2 text-right">Billed</th>
                  <th className="px-3 py-2 text-right">Collected</th>
                  <th className="px-3 py-2 text-right">Margin</th>
                  <th className="px-3 py-2 text-right">Billable h</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} className="border-t border-line">
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2 text-faint">{p.clientName ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.budgetCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.spentCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.billedCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.collectedCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.marginCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{(p.billableMinutes / 60).toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-[14px] font-semibold">People</h2>
        {people.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-faint">No time logged yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-card border border-line">
            <table className="w-full text-[12.5px]">
              <thead className="bg-surface-2 text-left">
                <tr>
                  <th className="px-3 py-2">Person</th>
                  <th className="px-3 py-2">Currency</th>
                  <th className="px-3 py-2 text-right">Billable h</th>
                  <th className="px-3 py-2 text-right">Billable value</th>
                  <th className="px-3 py-2 text-right">Non-billable h</th>
                  <th className="px-3 py-2 text-right">Billable share</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={`${p.accountSub}-${p.currency}`} className="border-t border-line">
                    <td className="px-3 py-2 font-medium">{p.name}</td>
                    <td className="px-3 py-2 text-faint">{p.currency}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{(p.billableMinutes / 60).toFixed(1)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{moneyFromCents(p.billableCents, p.currency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{(p.nonBillableMinutes / 60).toFixed(1)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{p.billableShare === null ? '—' : `${Math.round(p.billableShare * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {aging && aging.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[14px] font-semibold">Invoice aging</h2>
          {aging.map((bucket) => (
            <div key={bucket.currency} className="mt-4">
              <p className="text-[12px] font-medium text-muted">{bucket.currency}</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-5">
                {[
                  ['Current', bucket.currentCents],
                  ['1-30 days', bucket.due30Cents],
                  ['31-60 days', bucket.due60Cents],
                  ['61-90 days', bucket.due90Cents],
                  ['90+ days', bucket.olderCents],
                ].map(([label, value]) => (
                  <div key={label as string} className="rounded-card border border-line bg-bg p-4">
                    <p className="text-[12px] text-muted">{label}</p>
                    <p className="mt-1 text-[16px] font-semibold tabular-nums">{moneyFromCents(value as number, bucket.currency)}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[12px] text-faint">Outstanding {moneyFromCents(bucket.outstandingCents, bucket.currency)} · {bucket.overdueCount} overdue</p>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}