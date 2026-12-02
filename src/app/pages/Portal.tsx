import { ArrowLeft, CalendarClock, CheckCircle2, FileText, FolderKanban, LifeBuoy, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'

import { DocBody, DocumentBadge } from '../components/records'
import { Badge, Button, Card, Drawer, EmptyState, PageHeader, Skeleton, useToast } from '../components/ui'
import { api, useApiMutation, usePortal, usePortalDocument, usePortalProject } from '../lib/api'
import { cx } from '../lib/cx'
import { moneyFromCents, moneyCompact, relativeTime, shortDate } from '../lib/format'
import { SPRINT_STATUSES, phaseMeta, type Project, type ProjectDocument, riskScore } from '../../shared/types'

function Kpi({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-[12.5px] text-muted">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-[11.5px] text-faint">{hint}</p>}
    </Card>
  )
}

function Progress({ project }: { project: Project }) {
  const pct = project.budget ? Math.min(100, Math.round((project.spent / project.budget) * 100)) : 0
  const phase = phaseMeta(project.phase)
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between text-[12px] text-muted">
        <span>{phase.label}</span>
        <span className="tabular-nums">
          {project.doneItems ?? 0}/{project.openItems ?? 0} items · {pct}% budget
        </span>
      </div>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-[3px] bg-surface-2">
        <span
          className={cx('block h-full rounded-[3px]', project.health === 'red' ? 'bg-danger' : project.health === 'amber' ? 'bg-warning' : 'bg-success')}
          style={{ width: `${Math.max(pct, 3)}%` }}
        />
      </span>
    </div>
  )
}

export function PortalHome() {
  const { data, isLoading, error } = usePortal()

  if (isLoading) {
    return (
      <div className="mx-auto max-w-[1080px] p-5 sm:p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-4 h-24 rounded-card" />
        <Skeleton className="mt-3 h-64 rounded-card" />
      </div>
    )
  }
  if (error || !data) {
    return (
      <div className="mx-auto max-w-[640px] p-8">
        <EmptyState
          icon={<FolderKanban />}
          title="Your portal is not linked yet"
          description={(error as Error | null)?.message ?? 'Ask your delivery lead to link this account to your company.'}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[1080px] p-5 sm:p-8">
      <PageHeader title={data.client.name} subtitle={data.client.industry ?? 'Client portal'} />

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Active projects" value={data.kpis.activeProjects} />
        <Kpi label="Awaiting your sign-off" value={data.kpis.awaitingSignoff} hint={data.kpis.awaitingSignoff ? 'Action needed' : 'Nothing pending'} />
        <Kpi label="Documents signed" value={data.kpis.signedDocuments} />
        <Kpi label="Open risks" value={data.kpis.openRisks} />
      </div>

      <Card className="mt-5 overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[13px] font-semibold">Support & renewals</h2>
          <Link to="/invoices" className="text-[12.5px] text-muted hover:text-fg">
            Invoices
          </Link>
        </div>
        <ul className="divide-y divide-line">
          {data.services.map((service) => (
            <li key={service.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-tile bg-surface-2 text-muted">
                <LifeBuoy className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{service.name}</span>
                <span className="block truncate text-[12px] text-faint">
                  {service.kind === 'support' ? 'Support retainer' : service.kind === 'marketing' ? 'Marketing retainer' : service.kind === 'maintenance' ? 'Maintenance plan' : 'Service renewal'} · {service.cycle} ·{' '}
                  {moneyFromCents(service.amountCents, service.currency)}
                  {service.deliverables?.length ? ` · ${service.deliverables.filter((d) => d.status === 'done').length}/${service.deliverables.length} deliverables` : ''}
                </span>
              </span>
              <span className="text-[12px] text-muted">
                {service.nextRenewal ? `Renews ${shortDate(service.nextRenewal)}` : 'No renewal date'}
              </span>
              <Badge tone={service.status === 'active' ? 'success' : service.status === 'paused' ? 'warning' : 'neutral'}>{service.status}</Badge>
            </li>
          ))}
          {data.services.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-muted">Nothing on retainer yet.</li>}
        </ul>
      </Card>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-3">
          <h2 className="text-[14px] font-semibold">Engagements</h2>
          {data.projects.map((project) => (
            <Link key={project.id} to={`/projects/${project.id}`} className="block rounded-card border border-line p-4 transition-colors hover:bg-surface-2/40">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-[7px] bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px] text-muted">{project.code}</span>
                <span className="text-[14.5px] font-semibold">{project.name}</span>
                <Badge tone={project.status === 'closed' ? 'neutral' : project.health === 'green' ? 'success' : project.health === 'amber' ? 'warning' : 'danger'} dot>
                  {project.status === 'closed' ? 'Closed' : project.health === 'green' ? 'On track' : project.health === 'amber' ? 'Watch' : 'At risk'}
                </Badge>
                {project.targetDate && (
                  <span className="ml-auto inline-flex items-center gap-1 text-[11.5px] text-faint">
                    <CalendarClock className="size-3.5" />
                    {shortDate(project.targetDate)}
                  </span>
                )}
              </div>
              {project.summary && <p className="mt-1.5 line-clamp-2 text-[13px] text-muted">{project.summary}</p>}
              <Progress project={project} />
            </Link>
          ))}
          {data.projects.length === 0 && <EmptyState icon={<FolderKanban />} title="No engagements yet" description="Your projects will appear here once delivery starts." />}
        </div>

        <div className="flex flex-col gap-4">
          <Card className="p-4">
            <h2 className="text-[13px] font-semibold">Coming up</h2>
            <ul className="mt-2 flex flex-col gap-2">
              {data.milestones.map((milestone) => (
                <li key={milestone.id} className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-muted">
                    <CalendarClock className="size-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-medium">{milestone.label}</span>
                    <span className="block truncate text-[11.5px] text-faint">
                      {milestone.projectName} · {shortDate(milestone.date)}
                    </span>
                  </span>
                </li>
              ))}
              {data.milestones.length === 0 && <li className="py-3 text-[12.5px] text-muted">No upcoming milestones.</li>}
            </ul>
          </Card>

          <Card className="p-4">
            <h2 className="text-[13px] font-semibold">Open risks</h2>
            <ul className="mt-2 divide-y divide-line">
              {data.risks.slice(0, 5).map((risk) => (
                <li key={risk.id} className="flex items-center gap-2 py-2">
                  <Badge tone={riskScore(risk) >= 16 ? 'danger' : riskScore(risk) >= 9 ? 'warning' : 'neutral'}>{riskScore(risk)}</Badge>
                  <span className="min-w-0 flex-1 truncate text-[12.5px]">{risk.title}</span>
                </li>
              ))}
              {data.risks.length === 0 && <li className="py-3 text-[12.5px] text-muted">Nothing open.</li>}
            </ul>
          </Card>
        </div>
      </div>

      <PortalDocuments documents={data.documents} heading="Recent documents" />
    </div>
  )
}

function PortalDocuments({ documents, heading }: { documents: ProjectDocument[]; heading: string }) {
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <Card className="mt-5 overflow-hidden">
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="text-[13px] font-semibold">{heading}</h2>
        <span className="text-[12px] text-faint">
          <FileText className="mr-1 inline size-3.5" />
          {documents.length} shared
        </span>
      </div>
      <ul className="mt-2 divide-y divide-line">
        {documents.map((doc) => (
          <li key={doc.id}>
            <button type="button" onClick={() => setOpenId(doc.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2/40">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{doc.title}</span>
                <span className="block truncate text-[12px] text-faint">
                  {doc.projectName ? `${doc.projectName} · ` : ''}
                  {phaseMeta(doc.phase).label} · updated {relativeTime(doc.updatedAt)}
                </span>
              </span>
              <DocumentBadge status={doc.status} />
            </button>
          </li>
        ))}
        {documents.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-muted">No documents have been shared yet.</li>}
      </ul>
      <PortalDocumentDrawer id={openId} onClose={() => setOpenId(null)} />
    </Card>
  )
}

export function PortalDocumentDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const toast = useToast()
  const { data, isLoading } = usePortalDocument(id)
  const sign = useApiMutation((documentId: string) => api(`/portal/documents/${documentId}/sign`, { method: 'POST' }), ['portal', 'portal-project', 'portal-document'], {
    onSuccess: () => toast('Document signed off'),
  })
  const doc = data?.document

  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={doc?.title ?? 'Document'} width={720}>
      {isLoading || !doc ? (
        <div className="p-5">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-4 h-40 rounded-card" />
        </div>
      ) : (
        <div className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <DocumentBadge status={doc.status} />
            <Badge tone="neutral">{phaseMeta(doc.phase).label}</Badge>
            {doc.projectName && <span className="text-[12px] text-faint">{doc.projectName}</span>}
          </div>
          {doc.status === 'in_review' && (
            <div className="mt-4 rounded-card border border-line bg-surface-2/40 p-3">
              <p className="text-[12.5px] text-muted">This document is awaiting your sign-off. Signing records your acceptance for the phase gate.</p>
              <Button variant="primary" className="mt-2" loading={sign.isPending} onClick={() => sign.mutate(doc.id)}>
                <CheckCircle2 />
                Sign off
              </Button>
            </div>
          )}
          {doc.signedOffAt && <p className="mt-3 text-[12px] text-faint">Signed off {relativeTime(doc.signedOffAt)}</p>}
          <div className="mt-5">
            <DocBody body={doc.body} />
          </div>
        </div>
      )}
    </Drawer>
  )
}

export function PortalProjectPage() {
  const { id } = useParams()
  const { data, isLoading } = usePortalProject(id)
  const toast = useToast()
  const queryClient = useQueryClient()
  const [docId, setDocId] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  async function uploadFile(file: File) {
    if (!id) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('projectId', id)
      await api('/portal/attachments', { method: 'POST', body: form })
      await queryClient.invalidateQueries({ queryKey: ['portal-project', id] })
      toast('File uploaded')
    } catch (caught) {
      toast(caught instanceof Error ? caught.message : 'Could not upload file.', 'danger')
    } finally {
      setUploading(false)
    }
  }

  if (isLoading || !data) {
    return (
      <div className="mx-auto max-w-[1080px] p-5 sm:p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-4 h-24 rounded-card" />
        <Skeleton className="mt-3 h-64 rounded-card" />
      </div>
    )
  }

  const project = data.project
  const documents = data.documents ?? []
  const sprints = data.sprints ?? []
  const attachments = data.attachments ?? []

  return (
    <div className="mx-auto max-w-[1080px] p-5 sm:p-8">
      <Link to="/" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" />
        Portal
      </Link>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-[7px] bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px] text-muted">{project.code}</span>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em]">{project.name}</h1>
        <Badge tone={project.status === 'closed' ? 'neutral' : 'info'}>{project.status === 'closed' ? 'Closed' : phaseMeta(project.phase).label}</Badge>
      </div>
      {project.summary && <p className="mt-2 max-w-[760px] text-[13.5px] leading-relaxed text-muted">{project.summary}</p>}

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Phase" value={phaseMeta(project.phase).label} hint={phaseMeta(project.phase).gate} />
        <Kpi label="Backlog" value={`${project.openItems ?? 0} open`} hint={`${project.doneItems ?? 0} done`} />
        <Kpi label="Budget spent" value={moneyCompact(project.spent, project.currency)} hint={`of ${moneyCompact(project.budget, project.currency)}`} />
        <Kpi label="Target date" value={project.targetDate ? shortDate(project.targetDate) : '—'} hint={project.productOwner ? `Product Owner ${project.productOwner}` : undefined} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-4">
          <Card className="p-4">
            <h2 className="text-[13px] font-semibold">Sprints</h2>
            <ul className="mt-2 divide-y divide-line">
              {sprints.map((sprint) => (
                <li key={sprint.id} className="flex items-center gap-2 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{sprint.name}</span>
                    <span className="block truncate text-[11.5px] text-faint">
                      {sprint.startDate ? shortDate(sprint.startDate) : '—'} to {sprint.endDate ? shortDate(sprint.endDate) : '—'} · {sprint.completedPoints}/
                      {sprint.committedPoints ?? 0} pts
                    </span>
                  </span>
                  <Badge tone={SPRINT_STATUSES.find((s) => s.key === sprint.status)?.tone ?? 'neutral'}>
                    {SPRINT_STATUSES.find((s) => s.key === sprint.status)?.label ?? sprint.status}
                  </Badge>
                </li>
              ))}
              {sprints.length === 0 && <li className="py-3 text-[12.5px] text-muted">No sprints yet.</li>}
            </ul>
          </Card>

          <Card className="p-4">
            <h2 className="text-[13px] font-semibold">Ceremonies</h2>
            <ul className="mt-2 divide-y divide-line">
              {(data.meetings ?? []).slice(0, 8).map((meeting) => (
                <li key={meeting.id} className="py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{meeting.title}</span>
                    <span className="shrink-0 text-[11.5px] text-faint">{shortDate(meeting.heldAt)}</span>
                  </div>
                  {meeting.notes && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12px] leading-relaxed text-muted">{meeting.notes}</p>}
                </li>
              ))}
              {(data.meetings ?? []).length === 0 && <li className="py-3 text-[12.5px] text-muted">No minutes shared yet.</li>}
            </ul>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <PortalDocuments documents={documents} heading="Documents" />
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-[13px] font-semibold">
                <FileText className="size-4 text-faint" />
                Files
              </h2>
              <label className="cursor-pointer rounded-control border border-line px-2.5 py-1 text-[12px] hover:bg-surface-2">
                {uploading ? 'Uploading…' : 'Upload file'}
                <input type="file" className="hidden" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadFile(f); e.target.value = '' }} />
              </label>
            </div>
            <ul className="mt-2 divide-y divide-line">
              {attachments.map((file) => (
                <li key={file.id} className="flex items-center gap-2 py-2">
                  <a className="min-w-0 flex-1 truncate text-[12.5px] text-accent hover:underline" href={`/api/portal/attachments/${file.id}`} target="_blank" rel="noreferrer">
                    {file.name}
                  </a>
                  <span className="shrink-0 text-[11px] text-faint">{file.size ? `${Math.round(file.size / 1024)} KB` : ''}</span>
                </li>
              ))}
              {attachments.length === 0 && <li className="py-3 text-[12.5px] text-muted">No files shared yet.</li>}
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold">
              <ShieldAlert className="size-4 text-faint" />
              Risks and issues
            </h2>
            <ul className="mt-2 divide-y divide-line">
              {(data.risks ?? []).map((risk) => (
                <li key={risk.id} className="flex items-start gap-2 py-2">
                  <Badge tone={risk.status === 'closed' ? 'success' : riskScore(risk) >= 16 ? 'danger' : riskScore(risk) >= 9 ? 'warning' : 'neutral'}>
                    {risk.status === 'closed' ? 'Closed' : riskScore(risk)}
                  </Badge>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium">{risk.title}</span>
                    {risk.mitigation && <span className="block text-[11.5px] text-faint">{risk.mitigation}</span>}
                  </span>
                </li>
              ))}
              {(data.risks ?? []).length === 0 && <li className="py-3 text-[12.5px] text-muted">Nothing logged.</li>}
            </ul>
          </Card>
        </div>
      </div>

      <PortalDocumentDrawer id={docId} onClose={() => setDocId(null)} />
    </div>
  )
}
