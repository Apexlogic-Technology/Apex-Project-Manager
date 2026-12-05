import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Badge, Button, Card, Field, Input, Select, useToast } from '../components/ui'
import { api, useProjects } from '../lib/api'
import type { Invoice } from '../../shared/types'

type TimeEntry = {
  id: string
  projectId: string
  projectName: string
  userName: string
  workDate: string
  minutes: number
  description: string
  billable: boolean
  rateCents: number
  invoiceId: string | null
  status: 'draft' | 'submitted' | 'approved' | 'rejected'
}

const today = () => new Date().toISOString().slice(0, 10)
const money = (cents: number, currency = 'GHS') =>
  new Intl.NumberFormat(currency === 'GHS' ? 'en-GH' : 'en-US', { style: 'currency', currency }).format(cents / 100)
const currencySymbol = (currency: string) => (currency === 'USD' ? '$' : 'GH₵')

export function TimeInvoices() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const { data: projectData } = useProjects()
  const projects = useMemo(() => projectData?.items ?? [], [projectData?.items])
  const [projectId, setProjectId] = useState('')
  const [workDate, setWorkDate] = useState(today())
  const [minutes, setMinutes] = useState('60')
  const [description, setDescription] = useState('')
  const [billable, setBillable] = useState(true)
  const [hourlyRate, setHourlyRate] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [taxPercent, setTaxPercent] = useState('0')
  const [dueDate, setDueDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [fixedAmount, setFixedAmount] = useState('')
  const [fixedDescription, setFixedDescription] = useState('')
  const selectedProject = projects.find((project) => project.id === projectId)
  const projectCurrency = selectedProject?.currency ?? 'GHS'
  const projectBudget = selectedProject?.budget ?? 0

  const [timerRunning, setTimerRunning] = useState(false)
  const [timerStart, setTimerStart] = useState<number | null>(null)
  const [timerProject, setTimerProject] = useState('')
  const [timerDescription, setTimerDescription] = useState('')
  const [timerBillable, setTimerBillable] = useState(true)
  const [timerRate, setTimerRate] = useState('')
  const [timerNow, setTimerNow] = useState(Date.now())

  useEffect(() => {
    try {
      const raw = localStorage.getItem('ti-timer')
      if (raw) {
        const saved = JSON.parse(raw) as { start: number; project: string; description: string; billable: boolean; rate: string }
        setTimerStart(saved.start)
        setTimerProject(saved.project)
        setTimerDescription(saved.description)
        setTimerBillable(saved.billable)
        setTimerRate(saved.rate)
        setTimerRunning(true)
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (!timerRunning) return
    const id = window.setInterval(() => setTimerNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [timerRunning])

  useEffect(() => {
    if (timerRunning && timerStart) {
      localStorage.setItem('ti-timer', JSON.stringify({ start: timerStart, project: timerProject, description: timerDescription, billable: timerBillable, rate: timerRate }))
    }
  }, [timerRunning, timerStart, timerProject, timerDescription, timerBillable, timerRate])

  useEffect(() => {
    if (!projectId && projects.length) setProjectId(projects[0].id)
  }, [projectId, projects])

  // Projects are billed at their agreed fixed cost, so the agreed project
  // value is the default invoice amount.
  useEffect(() => {
    setFixedAmount(projectBudget ? String(projectBudget) : '')
  }, [projectId, projectBudget])

  const timeQuery = useQuery({
    queryKey: ['billing-time', projectId],
    queryFn: () => api<{ items: TimeEntry[] }>(`/billing/time?projectId=${encodeURIComponent(projectId)}`),
    enabled: Boolean(projectId),
  })
  const invoicesQuery = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => api<{ items: Invoice[] }>('/billing/invoices'),
  })
  const entries = timeQuery.data?.items ?? []
  const billableEntries = entries.filter((entry) => entry.billable && entry.rateCents > 0)
  const selectedEntries = useMemo(() => billableEntries.filter((entry) => selected.includes(entry.id)), [billableEntries, selected])
  const invoiceSubtotal = selectedEntries.reduce((sum, entry) => sum + Math.round((entry.minutes * entry.rateCents) / 60), 0)

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['billing-time'] }),
      queryClient.invalidateQueries({ queryKey: ['billing-invoices'] }),
    ])
  }

  async function addTime(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/billing/time', {
        method: 'POST',
        json: {
          projectId,
          workDate,
          minutes: Number(minutes),
          description,
          billable,
          rateCents: Math.round(Number(hourlyRate) * 100),
        },
      })
      setDescription('')
      setSelected([])
      await refresh()
      toast('Time entry saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save time entry.')
    } finally {
      setBusy(false)
    }
  }

  function startTimer() {
    const start = Date.now()
    setTimerStart(start)
    setTimerRunning(true)
    setTimerNow(start)
  }

  async function stopTimer() {
    if (!timerStart) return
    const elapsed = Math.max(60, Math.round((Date.now() - timerStart) / 60000) * 60)
    const minutes = Math.max(1, Math.round((Date.now() - timerStart) / 60000))
    setBusy(true)
    try {
      await api('/billing/time', {
        method: 'POST',
        json: {
          projectId: timerProject,
          workDate: today(),
          minutes,
          description: timerDescription || 'Timed work',
          billable: timerBillable,
          rateCents: Math.round(Number(timerRate) * 100),
        },
      })
      toast('Timer entry saved')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save timer entry.')
    } finally {
      setBusy(false)
      setTimerRunning(false)
      setTimerStart(null)
      localStorage.removeItem('ti-timer')
    }
    void elapsed
  }

  async function submitEntry(entryId: string) {
    setBusy(true)
    try {
      await api(`/billing/time/${entryId}/submit`, { method: 'POST' })
      await refresh()
      toast('Time submitted for review')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit time.')
    } finally {
      setBusy(false)
    }
  }

  async function approveEntry(entryId: string) {
    setBusy(true)
    try {
      await api(`/billing/time/${entryId}/approve`, { method: 'POST' })
      await refresh()
      toast('Time approved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not approve time.')
    } finally {
      setBusy(false)
    }
  }

  async function rejectEntry(entryId: string) {
    setBusy(true)
    try {
      await api(`/billing/time/${entryId}/reject`, { method: 'POST' })
      await refresh()
      toast('Time rejected')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reject time.')
    } finally {
      setBusy(false)
    }
  }

  async function remindInvoice(invoiceId: string) {
    setBusy(true)
    try {
      const result = await api<{ sent: boolean }>(`/billing/invoices/${invoiceId}/remind`, { method: 'POST' })
      toast(result.sent ? 'Reminder sent' : 'No client email on file')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send reminder.')
    } finally {
      setBusy(false)
    }
  }

  async function removeEntry(entryId: string) {
    setBusy(true)
    setError('')
    try {
      await api(`/billing/time/${entryId}`, { method: 'DELETE' })
      setSelected((current) => current.filter((value) => value !== entryId))
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete time entry.')
    } finally {
      setBusy(false)
    }
  }

  async function createInvoice(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const taxRateBps = Math.round(Number(taxPercent) * 100)
      const result = await api<{ invoice: Invoice }>('/billing/invoices', {
        method: 'POST',
        json: { projectId, timeEntryIds: selected, issueDate: today(), dueDate: dueDate || null, taxRateBps },
      })
      setSelected([])
      setDueDate('')
      await refresh()
      toast(`Draft ${result.invoice.invoiceNumber} created`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function createFixedInvoice(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const taxRateBps = Math.round(Number(taxPercent) * 100)
      const result = await api<{ invoice: Invoice }>('/billing/invoices', {
        method: 'POST',
        json: {
          projectId,
          fixedAmountCents: Math.round(Number(fixedAmount) * 100),
          description: fixedDescription.trim() || undefined,
          issueDate: today(),
          dueDate: dueDate || null,
          taxRateBps,
        },
      })
      setDueDate('')
      setFixedDescription('')
      await refresh()
      toast(`Draft ${result.invoice.invoiceNumber} created`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function issueInvoice(invoiceId: string) {
    setBusy(true)
    setError('')
    try {
      await api(`/billing/invoices/${invoiceId}/issue`, { method: 'POST' })
      await refresh()
      toast('Invoice marked as issued')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not issue invoice.')
    } finally {
      setBusy(false)
    }
  }

  async function payLink(invoiceId: string) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ authorizationUrl: string }>(`/billing/invoices/${invoiceId}/pay`, { method: 'POST' })
      window.open(result.authorizationUrl, '_blank', 'noopener')
      toast('Paystack checkout opened')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not open the payment link.')
    } finally {
      setBusy(false)
    }
  }

  async function markPaid(invoiceId: string) {
    if (!window.confirm('Mark this invoice as paid? Use this for a bank transfer or cash you received outside Paystack.')) return
    setBusy(true)
    setError('')
    try {
      await api(`/billing/invoices/${invoiceId}/paid`, { method: 'POST', json: {} })
      await refresh()
      toast('Invoice marked paid')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not mark the invoice paid.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteInvoice(invoiceId: string) {
    if (!window.confirm('Delete this draft invoice? Its time entries will be available for a future invoice.')) return
    setBusy(true)
    setError('')
    try {
      await api(`/billing/invoices/${invoiceId}`, { method: 'DELETE' })
      await refresh()
      toast('Draft invoice deleted')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete invoice.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1080px] p-5 sm:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Time & invoices</h1>
          <p className="mt-1 text-[13px] text-muted">Each project is billed in its own currency at the agreed fixed cost. Logging hours is optional and stays internal unless you bill them. Invoices collect through Paystack once it is connected in Settings. Tax is entered manually per invoice.</p>
        </div>
      </header>

      {error && <p role="alert" className="mt-4 rounded-card border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</p>}

      <div className="mt-5 grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className="p-4">
                      <h2 className="text-[14px] font-semibold">Log time</h2>
            <div className="mt-3 rounded-control border border-line bg-bg/50 p-3">
              <p className="text-[12.5px] font-medium">Timer</p>
              {timerRunning ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[16px] tabular-nums">{Math.floor((timerNow - (timerStart ?? timerNow)) / 60000)}:{String(Math.floor(((timerNow - (timerStart ?? timerNow)) % 60000) / 1000)).padStart(2, '0')}</span>
                  <Select value={timerProject} onChange={(e) => setTimerProject(e.target.value)} className="w-[180px]">
                    <option value="">Project</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                  <Input className="flex-1 min-w-[160px]" placeholder="What work was done?" value={timerDescription} onChange={(e) => setTimerDescription(e.target.value)} />
                  <Input type="number" min="0" step="0.01" className="w-[100px]" placeholder="Rate" value={timerRate} onChange={(e) => setTimerRate(e.target.value)} />
                  <label className="flex items-center gap-1 text-[12px]"><input type="checkbox" checked={timerBillable} onChange={(e) => setTimerBillable(e.target.checked)} /> Billable</label>
                  <Button variant="primary" disabled={busy || !timerProject || !timerDescription.trim()} onClick={() => void stopTimer()}>Stop & save</Button>
                </div>
              ) : (
                <Button className="mt-2" size="sm" onClick={startTimer}>Start timer</Button>
              )}
            </div>
          <form onSubmit={addTime} className="mt-3 flex flex-col gap-3">
            <Field label="Project">
              <Select value={projectId} onChange={(event) => { setProjectId(event.target.value); setSelected([]) }} required>
                <option value="">Choose a project</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date"><Input type="date" required value={workDate} onChange={(event) => setWorkDate(event.target.value)} /></Field>
              <Field label="Minutes"><Input type="number" min={1} max={1440} required value={minutes} onChange={(event) => setMinutes(event.target.value)} /></Field>
            </div>
            <Field label="Description"><Input maxLength={300} required value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What work was done?" /></Field>
            <Field label={`Hourly rate (${currencySymbol(projectCurrency)})`}>
              <Input type="number" min="0" step="0.01" required value={hourlyRate} onChange={(event) => setHourlyRate(event.target.value)} placeholder="e.g. 125.00" />
            </Field>
            <label className="flex items-center gap-2 text-[12.5px] text-muted">
              <input type="checkbox" checked={billable} onChange={(event) => setBillable(event.target.checked)} />
              Billable
            </label>
            <Button type="submit" variant="primary" loading={busy} disabled={!projectId || !description.trim()}>Save time</Button>
          </form>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="p-4">
            <h2 className="text-[14px] font-semibold">Fixed project fee</h2>
            <p className="mt-1 text-[12px] text-muted">Bill the agreed project cost as one amount, with no hourly calculation.</p>
            <form onSubmit={createFixedInvoice} className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={`Fixed amount (${currencySymbol(projectCurrency)})`}>
                <Input type="number" min="0.01" step="0.01" required value={fixedAmount} onChange={(event) => setFixedAmount(event.target.value)} placeholder="e.g. 25000.00" />
              </Field>
              <Field label="Invoice line (optional)">
                <Input maxLength={300} value={fixedDescription} onChange={(event) => setFixedDescription(event.target.value)} placeholder="Fixed project fee" />
              </Field>
              <Field label="Manual tax rate (%)"><Input type="number" min="0" max="100" step="0.01" value={taxPercent} onChange={(event) => setTaxPercent(event.target.value)} /></Field>
              <Field label="Due date (optional)"><Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></Field>
              <div className="sm:col-span-2">
                <Button type="submit" variant="primary" loading={busy} disabled={!projectId || !(Number(fixedAmount) > 0)}>Create draft invoice</Button>
              </div>
            </form>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-line p-4">
              <h2 className="text-[14px] font-semibold">Unbilled time</h2>
              <p className="mt-1 text-[12px] text-muted">Select billable entries for this project to create a draft invoice.</p>
            </div>
            {entries.length ? (
              <ul className="divide-y divide-line">
                {entries.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
                    {entry.billable && entry.rateCents > 0 && (
                      <input type="checkbox" aria-label={`Select ${entry.description}`} checked={selected.includes(entry.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, entry.id] : current.filter((value) => value !== entry.id))} />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium">{entry.description}</span>
                      <span className="block text-[11.5px] text-faint">{entry.workDate} · {entry.userName} · {(entry.minutes / 60).toFixed(2)} h · {money(entry.rateCents, projectCurrency)}/h{entry.billable ? '' : ' · non-billable'} · {entry.status}</span>
                    </span>
                    {entry.billable && entry.rateCents > 0 && <span className="text-[12.5px] tabular-nums">{money(Math.round(entry.minutes * entry.rateCents / 60), projectCurrency)}</span>}
                    {entry.status === 'draft' || entry.status === 'rejected' ? <Button size="sm" disabled={busy} onClick={() => submitEntry(entry.id)}>Submit</Button> : null}
                    {entry.status === 'submitted' ? <>
                      <Button size="sm" variant="primary" disabled={busy} onClick={() => approveEntry(entry.id)}>Approve</Button>
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => rejectEntry(entry.id)}>Reject</Button>
                    </> : null}
                    <Button size="sm" variant="ghost" disabled={busy || entry.status === 'approved'} onClick={() => removeEntry(entry.id)}>Delete</Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-8 text-center text-[13px] text-muted">{projectId ? 'No unbilled time for this project.' : 'Create a project to start tracking time.'}</p>
            )}
            {selected.length > 0 && (
              <form onSubmit={createInvoice} className="border-t border-line bg-bg/50 p-4">
                <h3 className="text-[13px] font-semibold">Create draft invoice · {money(invoiceSubtotal, projectCurrency)}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Manual tax rate (%)"><Input type="number" min="0" max="100" step="0.01" value={taxPercent} onChange={(event) => setTaxPercent(event.target.value)} /></Field>
                  <Field label="Due date (optional)"><Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></Field>
                </div>
                <Button className="mt-3" type="submit" variant="primary" loading={busy} disabled={!selected.length}>Create draft invoice</Button>
                <p className="mt-2 text-[11.5px] text-faint">Tax is a manually supplied rate; this app does not calculate jurisdiction-specific taxes.</p>
              </form>
            )}
          </Card>
        </div>
      </div>

      <section className="mt-6">
        <h2 className="text-[14px] font-semibold">Invoices</h2>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line">
          {(invoicesQuery.data?.items ?? []).map((invoice) => (
            <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{invoice.invoiceNumber} · {invoice.clientName}</span>
                <span className="block truncate text-[12px] text-faint">{invoice.projectName} · issued {invoice.issueDate} · tax {(invoice.taxRateBps / 100).toFixed(2)}%</span>
              </span>
              <span className="font-medium tabular-nums">{money(invoice.totalCents, invoice.currency)}</span>
              <Badge tone={invoice.status === 'paid' ? 'success' : invoice.status === 'issued' ? 'info' : 'neutral'}>
                {invoice.status === 'paid' ? 'Paid' : invoice.status === 'issued' ? 'Issued' : 'Draft'}
              </Badge>
              <Button size="sm" onClick={() => window.open(`/api/billing/invoices/${invoice.id}/print`, '_blank', 'noopener')}>Print</Button>
              {invoice.status === 'issued' && <Button size="sm" variant="primary" disabled={busy} onClick={() => void payLink(invoice.id)}>Pay link</Button>}
              {invoice.status === 'issued' && <Button size="sm" disabled={busy} onClick={() => void markPaid(invoice.id)}>Mark paid</Button>}
              {invoice.status === 'issued' && <Button size="sm" disabled={busy} onClick={() => void remindInvoice(invoice.id)}>Remind</Button>}
              {invoice.status === 'paid' && <Button size="sm" onClick={() => window.open(`/api/billing/invoices/${invoice.id}/receipt`, '_blank', 'noopener')}>Receipt</Button>}
              {invoice.status === 'draft' && <Button size="sm" variant="primary" disabled={busy} onClick={() => issueInvoice(invoice.id)}>Issue</Button>}
              {invoice.status === 'draft' && <Button size="sm" variant="danger" disabled={busy} onClick={() => deleteInvoice(invoice.id)}>Delete</Button>}
            </li>
          ))}
          {!invoicesQuery.data?.items.length && <li className="p-8 text-center text-[13px] text-muted">No invoices yet.</li>}
        </ul>
      </section>
      <p className="mt-4 text-[11.5px] text-faint">Payments are collected through Paystack when a secret key is saved in Settings → Payments. Print or save an invoice as PDF from the browser; no accounting sync or jurisdictional tax calculation is included.</p>
    </div>
  )
}
