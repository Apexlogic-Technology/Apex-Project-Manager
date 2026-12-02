import { CreditCard, Receipt } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'

import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, useToast } from '../components/ui'
import { api, usePortalInvoices } from '../lib/api'
import { moneyFromCents, shortDate } from '../lib/format'
import type { Invoice } from '../../shared/types'

const statusMeta = (invoice: Invoice) =>
  invoice.status === 'paid'
    ? { label: 'Paid', tone: 'success' as const }
    : invoice.status === 'cancelled'
      ? { label: 'Cancelled', tone: 'neutral' as const }
      : { label: 'Due', tone: 'info' as const }

export function PortalInvoices() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const { data, isLoading } = usePortalInvoices()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const payment = params.get('payment')

  // Paystack returns to /api/portal/payments/callback, which settles the
  // invoice and then sends the browser here with the outcome.
  useEffect(() => {
    if (!payment) return
    if (payment === 'success') toast('Payment received — thank you.')
    else if (payment === 'invalid' || payment === 'failed') toast('That payment did not complete. You can try again.', 'danger')
    else toast('We could not confirm the payment yet. Check again in a moment.', 'danger')
    void queryClient.invalidateQueries({ queryKey: ['portal-invoices'] })
    setParams({}, { replace: true })
  }, [payment, queryClient, setParams, toast])

  const invoices = data?.items ?? []
  const outstanding = invoices.filter((invoice) => invoice.status === 'issued')
  const outstandingTotal = outstanding.reduce((sum, invoice) => sum + invoice.totalCents, 0)
  const configured = data?.payments.configured ?? false

  async function pay(invoiceId: string) {
    setBusyId(invoiceId)
    setError('')
    try {
      const result = await api<{ authorizationUrl: string }>(`/portal/invoices/${invoiceId}/pay`, { method: 'POST' })
      window.location.assign(result.authorizationUrl)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start the payment.')
      setBusyId(null)
    }
  }

  return (
    <div className="mx-auto max-w-[900px] p-5 sm:p-8">
      <PageHeader title="Invoices" subtitle="Bills from your delivery team, payable in Ghana cedis." />

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Outstanding</p>
          <p className="mt-1 text-[22px] font-semibold tabular-nums">{moneyFromCents(outstandingTotal)}</p>
          <p className="mt-0.5 text-[11.5px] text-faint">
            {outstanding.length === 0 ? 'Nothing to pay' : `${outstanding.length} invoice${outstanding.length === 1 ? '' : 's'} awaiting payment`}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Payment method</p>
          <p className="mt-1 text-[15px] font-semibold">{configured ? 'Paystack checkout' : 'Not enabled yet'}</p>
          <p className="mt-0.5 text-[11.5px] text-faint">
            {configured
              ? `Card, mobile money and bank transfer in GH₵${data?.payments.testMode ? ' · test mode' : ''}`
              : 'Your delivery team has not switched on online payment. Ask them how to pay.'}
          </p>
        </Card>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-card border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">
          {error}
        </p>
      )}

      <Card className="mt-5 overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="text-[13.5px] font-semibold">Your invoices</h2>
        </div>
        {isLoading ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-12 rounded-control" />
            ))}
          </div>
        ) : invoices.length === 0 ? (
          <EmptyState icon={<Receipt />} title="No invoices yet" description="Issued invoices will appear here with anything still to pay." />
        ) : (
          <ul className="divide-y divide-line">
            {invoices.map((invoice) => {
              const meta = statusMeta(invoice)
              return (
                <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-muted">
                    <Receipt className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">
                      {invoice.invoiceNumber}
                      {invoice.projectName ? ` · ${invoice.projectName}` : ''}
                    </span>
                    <span className="block truncate text-[12px] text-faint">
                      Issued {shortDate(invoice.issueDate)}
                      {invoice.dueDate ? ` · due ${shortDate(invoice.dueDate)}` : ''}
                      {invoice.paidAt ? ` · paid ${shortDate(invoice.paidAt)}` : ''}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">{moneyFromCents(invoice.totalCents, invoice.currency)}</span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {invoice.status === 'paid' && (
                    <Button size="sm" onClick={() => window.open(`/api/portal/invoices/${invoice.id}/receipt`, '_blank', 'noopener')}>
                      Receipt
                    </Button>
                  )}
                  {invoice.status === 'issued' && configured && (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busyId === invoice.id}
                      disabled={Boolean(busyId)}
                      onClick={() => void pay(invoice.id)}
                    >
                      <CreditCard />
                      Pay
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <p className="mt-4 text-[11.5px] text-faint">
        Payments are processed by Paystack. This page shows the record your delivery team keeps; your receipt comes from Paystack.
      </p>
    </div>
  )
}
