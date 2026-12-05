import { ArrowLeft, CalendarClock, CheckCircle2, FileText, FolderKanban, History, MessageSquare, Pencil, Plus, ShieldAlert, Sparkles, Trash2, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { AiDocumentDialog } from '../components/ai-document'
import { AiFollowUpDialog } from '../components/ai-follow-up'
import { AiImportDialog } from '../components/ai-import'
import { WorkItemBoard } from '../components/board'
import { GitHubProject } from '../components/GitHubProject'
import { MeetingForm, ProjectForm, RiskForm, SprintForm, WorkItemForm } from '../components/forms'
import { AttachmentsPanel, DocumentDrawer, HealthBadge, PhaseBadge, PhaseChecklist } from '../components/records'
import { Badge, Button, Card, ConfirmDialog, EmptyState, Menu, Select, Skeleton, useToast } from '../components/ui'
import { api, useActivity, useApiMutation, useItems, useMe, useProject } from '../lib/api'
import { cx } from '../lib/cx'
import { longDate, moneyCompact, relativeTime, shortDate } from '../lib/format'
import {
  MEMBER_ROLES,
  PROJECT_PHASES,
  SPRINT_STATUSES,
  phaseMeta,
  riskScore,
  type ItemStatus,
  type Meeting,
  type Risk,
  type Sprint,
  type WorkItem,
} from '../../shared/types'

type Tab = 'delivery' | 'documents' | 'risks' | 'ceremonies' | 'activity' | 'github'
const EMPTY_ITEMS: WorkItem[] = []

export function ProjectDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, isLoading } = useProject(id)
  const { data: me } = useMe()
  const { data: itemData } = useItems({ projectId: id })
  const { data: activityData } = useActivity(id)
  const [tab, setTab] = useState<Tab>('delivery')
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [docId, setDocId] = useState<string | null>(null)
  const [aiImportOpen, setAiImportOpen] = useState(false)
  const [aiDocOpen, setAiDocOpen] = useState(false)
  const [followUpMeeting, setFollowUpMeeting] = useState<Meeting | null>(null)
  const [itemForm, setItemForm] = useState<{ status: ItemStatus; sprintId: string | null } | null>(null)
  const [editItem, setEditItem] = useState<WorkItem | null>(null)
  const [sprintForm, setSprintForm] = useState<{ sprint?: Sprint } | null>(null)
  const [riskForm, setRiskForm] = useState<{ risk?: Risk } | null>(null)
  const [meetingForm, setMeetingForm] = useState<{ meeting?: Meeting } | null>(null)
  const [sprintFilter, setSprintFilter] = useState<string>('all')

  const project = data?.project
  const sprints = data?.sprints ?? []
  const items = itemData?.items ?? EMPTY_ITEMS
  const documents = data?.documents ?? []

  const activeSprint = sprints.find((sprint) => sprint.status === 'active')

  useEffect(() => {
    if (activeSprint && sprintFilter === 'all') setSprintFilter(activeSprint.id)
  }, [activeSprint, sprintFilter])

  const move = useApiMutation(
    (input: { id: string; status: ItemStatus }) => api(`/items/${input.id}`, { method: 'PATCH', json: { status: input.status } }),
    ['items', 'project', 'projects', 'overview'],
  )
  const setPhase = useApiMutation((phase: string) => api(`/projects/${id}`, { method: 'PATCH', json: { phase } }), ['project', 'projects', 'overview'], {
    onSuccess: (_, phase) => toast(`Moved to ${phaseMeta(phase as string).label}`),
    onError: (error) => toast(error.message, 'danger'),
  })
  const setSprintStatus = useApiMutation(
    (input: { sprintId: string; status: string }) => api(`/sprints/${input.sprintId}`, { method: 'PATCH', json: { status: input.status } }),
    ['project', 'projects', 'overview'],
    { onSuccess: () => toast('Sprint updated') },
  )
  const closeRisk = useApiMutation((riskId: string) => api(`/risks/${riskId}`, { method: 'PATCH', json: { status: 'closed' } }), ['risks', 'project', 'overview'], {
    onSuccess: () => toast('Risk closed'),
  })
  const remove = useApiMutation(() => api(`/projects/${id}`, { method: 'DELETE' }), ['projects', 'overview', 'clients', 'documents', 'items'], {
    onSuccess: () => {
      setDeleting(false)
      toast('Project deleted')
      void navigate('/projects')
    },
  })

  const visibleItems = useMemo(() => {
    if (sprintFilter === 'all') return items
    if (sprintFilter === 'backlog') return items.filter((item) => !item.sprintId)
    return items.filter((item) => item.sprintId === sprintFilter)
  }, [items, sprintFilter])

  const selectedSprint = sprints.find((sprint) => sprint.id === sprintFilter)
  // Only the kinds an admin marked as gates count towards this phase gate.
  const gateKeys = me?.gateDocuments ?? []
  const gateDocs = documents.filter((doc) => doc.status === 'signed' && gateKeys.includes(doc.kind)).length
  const openRisks = (data?.risks ?? []).filter((risk) => risk.status !== 'closed')

  if (isLoading || !project) {
    return (
      <div className="mx-auto max-w-[1240px] p-5 sm:p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="mt-4 h-24 rounded-card" />
        <Skeleton className="mt-3 h-[420px] rounded-card" />
      </div>
    )
  }

  const budgetPct = project.budget ? Math.round((project.spent / project.budget) * 100) : 0
  const totalItems = (project.openItems ?? 0) + (project.doneItems ?? 0)

  return (
    <div className="mx-auto max-w-[1240px] p-5 sm:p-8">
      <Link to="/projects" className="inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        <ArrowLeft className="size-3.5" />
        Projects
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-[7px] bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-muted">{project.code}</span>
            <h1 className="text-[24px] font-semibold tracking-[-0.02em]">{project.name}</h1>
            <HealthBadge health={project.health} />
          </div>
          <p className="mt-1 text-[13.5px] text-muted">
            {project.clientId ? (
              <Link to={`/clients?client=${project.clientId}`} className="hover:underline">
                {project.clientName}
              </Link>
            ) : (
              'Internal'
            )}
            {project.productOwner ? ` · Product Owner ${project.productOwner}` : ''}
            {project.deliveryLead ? ` · Delivery lead ${project.deliveryLead}` : ''}
          </p>
          {project.summary && <p className="mt-2 max-w-[720px] text-[13.5px] leading-relaxed text-muted">{project.summary}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setAiImportOpen(true)} title="Extract board items and risks from a project PDF">
            <Sparkles />
            Import doc
          </Button>
          <Button onClick={() => setEditing(true)}>
            <Pencil />
            Edit
          </Button>
          <Menu
            trigger={
              <Button size="icon" aria-label="Project actions">
                ⋯
              </Button>
            }
            items={[
              { label: 'Delete project', onSelect: () => setDeleting(true), danger: true, icon: <Trash2 /> },
              { label: 'Documents library', onSelect: () => navigate('/documents'), icon: <FileText /> },
              { label: 'Risk register', onSelect: () => navigate('/risks'), icon: <ShieldAlert /> },
            ]}
          />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Budget burn</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{moneyCompact(project.spent, project.currency)}</p>
          <p className="text-[11.5px] text-faint">of {moneyCompact(project.budget, project.currency)} · {budgetPct}%</p>
          <span className="mt-2 block h-1.5 overflow-hidden rounded-[3px] bg-surface-2">
            <span
              className={cx('block h-full rounded-[3px]', project.health === 'red' ? 'bg-danger' : project.health === 'amber' ? 'bg-warning' : 'bg-success')}
              style={{ width: `${Math.min(100, budgetPct)}%` }}
            />
          </span>
        </Card>
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Backlog</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{project.openItems ?? 0} open</p>
          <p className="text-[11.5px] text-faint">{project.doneItems ?? 0} of {totalItems} done</p>
          <button type="button" onClick={() => setTab('delivery')} className="mt-2 text-[11.5px] text-accent hover:underline">
            Open delivery board
          </button>
        </Card>
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Current sprint</p>
          <p className="mt-1 truncate text-[20px] font-semibold">{activeSprint?.name ?? 'None active'}</p>
          <p className="text-[11.5px] text-faint">
            {activeSprint ? `${activeSprint.completedPoints} of ${activeSprint.committedPoints ?? 0} pts done` : 'Plan the next sprint'}
          </p>
          <p className="mt-2 truncate text-[11.5px] text-faint">{activeSprint?.goal ?? 'No sprint in progress'}</p>
        </Card>
        <Card className="p-4">
          <p className="text-[12.5px] text-muted">Documentation</p>
          <p className="mt-1 text-[20px] font-semibold tabular-nums">{gateDocs} signed</p>
          <p className="text-[11.5px] text-faint">{documents.length} documents · {openRisks.length} open risks</p>
          <button type="button" onClick={() => setTab('documents')} className="mt-2 text-[11.5px] text-accent hover:underline">
            Review the checklist
          </button>
        </Card>
      </div>

      {/* Phase stepper */}
      <div className="scrollbar-thin mt-4 overflow-x-auto">
        <ol className="flex min-w-[760px] items-stretch gap-1 rounded-card border border-line bg-bg/60 p-1">
          {PROJECT_PHASES.map((phase) => {
            const current = project.phase === phase.key
            const reached = PROJECT_PHASES.findIndex((p) => p.key === project.phase) >= phase.number
            return (
              <li key={phase.key} className="flex-1">
                <button
                  type="button"
                  onClick={() => !current && setPhase.mutate(phase.key)}
                  title={phase.summary}
                  className={cx(
                    'flex h-14 w-full flex-col items-start justify-center rounded-[12px] px-2.5 text-left transition-colors',
                    current ? 'bg-surface shadow-card' : reached ? 'hover:bg-surface/70' : 'hover:bg-surface/50',
                  )}
                >
                  <span className={cx('flex items-center gap-1.5 text-[11px] font-medium', current ? 'text-accent' : reached ? 'text-muted' : 'text-faint')}>
                    {reached && !current ? <CheckCircle2 className="size-3 text-success" /> : <span>{phase.number}</span>}
                    {phase.label}
                  </span>
                  <span className={cx('mt-0.5 truncate text-[10.5px]', current ? 'text-muted' : 'text-faint')}>{phase.gate}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="mt-5 flex items-center gap-1 border-b border-line">
        {(
          [
            ['delivery', `Delivery (${items.length})`],
            ['documents', `Documents (${documents.length})`],
            ['risks', `Risks (${openRisks.length})`],
            ['ceremonies', `Ceremonies (${data?.meetings.length ?? 0})`],
            ['activity', 'Activity'],
            ['github', 'GitHub'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cx(
              '-mb-px h-10 border-b-2 px-3 text-[13px] font-medium transition-colors',
              tab === key ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'delivery' && (
        <div className="mt-4">
          <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { key: 'all', label: 'All items' },
              { key: 'backlog', label: 'Backlog' },
              ...sprints.map((sprint) => ({ key: sprint.id, label: sprint.name })),
            ].map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setSprintFilter(chip.key)}
                className={cx(
                  'h-8 shrink-0 rounded-control border px-3 text-[12.5px] font-medium transition-colors',
                  sprintFilter === chip.key ? 'border-fg bg-fg text-white' : 'border-line-strong bg-surface text-muted hover:text-fg',
                )}
              >
                {chip.label}
              </button>
            ))}
            <Button size="sm" className="ml-auto shrink-0" onClick={() => setSprintForm({})}>
              <Plus />
              New sprint
            </Button>
            <Button size="sm" variant="primary" className="shrink-0" onClick={() => setItemForm({ status: 'backlog', sprintId: selectedSprint?.id ?? null })}>
              <Plus />
              Add item
            </Button>
          </div>

          {selectedSprint && (
            <Card className="mt-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[15px] font-semibold">{selectedSprint.name}</h2>
                    <Badge tone={SPRINT_STATUSES.find((s) => s.key === selectedSprint.status)?.tone ?? 'neutral'}>
                      {SPRINT_STATUSES.find((s) => s.key === selectedSprint.status)?.label}
                    </Badge>
                  </div>
                  <p className="mt-1 max-w-[620px] text-[13px] text-muted">{selectedSprint.goal ?? 'No sprint goal set'}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-faint">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3.5" />
                      {selectedSprint.startDate ? shortDate(selectedSprint.startDate) : '—'} to {selectedSprint.endDate ? shortDate(selectedSprint.endDate) : '—'}
                    </span>
                    <span className="tabular-nums">{selectedSprint.completedPoints} of {selectedSprint.committedPoints ?? 0} pts done</span>
                    <span className="tabular-nums">Capacity {selectedSprint.capacity} pts</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={selectedSprint.status}
                    onChange={(e) => setSprintStatus.mutate({ sprintId: selectedSprint.id, status: e.target.value })}
                    className="w-[140px]"
                  >
                    {SPRINT_STATUSES.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                  <Button size="icon" aria-label="Edit sprint" onClick={() => setSprintForm({ sprint: selectedSprint })}>
                    <Pencil />
                  </Button>
                </div>
              </div>
            </Card>
          )}

          <div className="mt-4">
            <WorkItemBoard
              items={visibleItems}
              onMove={(itemId, status) => move.mutate({ id: itemId, status })}
              onOpen={(itemId) => setEditItem(items.find((item) => item.id === itemId) ?? null)}
              onAdd={(status) => setItemForm({ status, sprintId: sprintFilter === 'all' || sprintFilter === 'backlog' ? null : sprintFilter })}
            />
          </div>
          {visibleItems.length === 0 && (
            <EmptyState
              icon={<FolderKanban />}
              title="Nothing in this view"
              description="Add stories to the backlog, then pull them into a sprint at planning."
              action={
                <Button variant="primary" onClick={() => setItemForm({ status: 'backlog', sprintId: selectedSprint?.id ?? null })}>
                  <Plus />
                  Add item
                </Button>
              }
            />
          )}
        </div>
      )}

      {tab === 'documents' && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
          <PhaseChecklist projectId={project.id} documents={documents} onOpen={setDocId} />
          <div className="flex flex-col gap-3">
            <Card className="p-4">
              <div className="flex items-center gap-2">
                <Sparkles className="size-3.5 text-accent" />
                <h2 className="text-[13px] font-semibold">Prepare a document</h2>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                Complete an existing template from the project record and an optional source PDF. The result stays a draft until you review it.
              </p>
              <Button size="sm" className="mt-3" onClick={() => setAiDocOpen(true)}>
                <Sparkles /> AI draft
              </Button>
            </Card>
            <Card className="p-4">
              <h2 className="text-[13px] font-semibold">How this works</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                Each phase has the documents the process calls for. Gate documents — the contract, charter, definition of done, architecture, UAT,
                handover and acceptance — must be signed off before the phase can close. Everything else stays living.
              </p>
            </Card>
            <Card className="p-4">
              <AttachmentsPanel files={data?.attachments ?? []} target={{ projectId: project.id }} />
            </Card>
            <Card className="p-4">
              <h2 className="text-[13px] font-semibold">Phase gate</h2>
              <p className="mt-1 text-[12.5px] text-muted">{phaseMeta(project.phase).gate}</p>
              <div className="mt-2 flex items-center gap-2">
                <PhaseBadge phase={project.phase} />
                <span className="text-[12px] text-faint">
                  {documents.filter((doc) => doc.status === 'signed').length} of {documents.length} signed
                </span>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'risks' && (
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Risk and issue register</h2>
            <Button size="sm" variant="primary" onClick={() => setRiskForm({})}>
              <Plus />
              Log risk
            </Button>
          </div>
          <ul className="mt-3 divide-y divide-line rounded-card border border-line">
            {(data?.risks ?? []).map((risk) => (
              <li key={risk.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Badge tone={riskScore(risk) >= 16 ? 'danger' : riskScore(risk) >= 9 ? 'warning' : 'neutral'}>{riskScore(risk)}</Badge>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{risk.title}</span>
                  <span className="block truncate text-[12px] text-faint">
                    {risk.kind === 'issue' ? 'Issue' : 'Risk'} · owner {risk.owner ?? 'unassigned'} · L{risk.likelihood}/I{risk.impact}
                    {risk.mitigation ? ` · ${risk.mitigation}` : ''}
                  </span>
                </span>
                <Badge tone={risk.status === 'closed' ? 'success' : risk.status === 'mitigating' ? 'info' : 'warning'}>
                  {risk.status === 'closed' ? 'Closed' : risk.status === 'mitigating' ? 'Mitigating' : 'Open'}
                </Badge>
                {risk.status !== 'closed' && (
                  <Button size="sm" variant="ghost" onClick={() => closeRisk.mutate(risk.id)}>
                    Close
                  </Button>
                )}
                <Button size="icon-sm" variant="ghost" aria-label="Edit risk" onClick={() => setRiskForm({ risk })}>
                  <Pencil />
                </Button>
              </li>
            ))}
            {(data?.risks.length ?? 0) === 0 && <li className="py-10 text-center text-[13px] text-muted">Nothing logged. Add the first risk before it becomes an issue.</li>}
          </ul>
        </div>
      )}

      {tab === 'ceremonies' && (
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Ceremonies and minutes</h2>
            <Button size="sm" variant="primary" onClick={() => setMeetingForm({})}>
              <Plus />
              Log ceremony
            </Button>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {(data?.meetings ?? []).map((meeting) => (
              <Card key={meeting.id} className="p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={meeting.kind === 'retro' ? 'accent' : meeting.kind === 'review' ? 'success' : 'info'}>
                    {meeting.kind === 'standup' ? 'Stand-up' : meeting.kind}
                  </Badge>
                  <h3 className="text-[13.5px] font-semibold">{meeting.title}</h3>
                  <span className="text-[12px] text-faint">{longDate(meeting.heldAt)}</span>
                  {meeting.notes && (
                    <button
                      type="button"
                      onClick={() => setFollowUpMeeting(meeting)}
                      className="ml-auto inline-flex items-center gap-1 text-[12px] text-accent hover:underline"
                    >
                      <Sparkles className="size-3.5" />
                      Follow-ups
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMeetingForm({ meeting })}
                    className={cx('text-[12px] text-faint hover:text-fg', !meeting.notes && 'ml-auto')}
                  >
                    Edit
                  </button>
                </div>
                {meeting.attendees && (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-[12px] text-muted">
                    <Users className="size-3.5 text-faint" />
                    {meeting.attendees}
                  </p>
                )}
                {meeting.notes && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-fg/90">{meeting.notes}</p>}
              </Card>
            ))}
            {(data?.meetings.length ?? 0) === 0 && (
              <EmptyState icon={<MessageSquare />} title="No ceremonies logged" description="Kickoff, reviews, retros and status meetings keep the governance trail." />
            )}
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Activity</h2>
            <span className="text-[12px] text-faint">Everything changed in this project, newest first</span>
          </div>
          <ul className="mt-3 divide-y divide-line rounded-card border border-line">
            {(activityData?.items ?? []).map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
                  <History className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px]">{entry.summary}</span>
                  <span className="block truncate text-[11.5px] text-faint">
                    {entry.actorName ?? entry.actorEmail ?? 'Someone'} · {MEMBER_ROLES.find((role) => role.key === entry.actorRole)?.label ?? entry.actorRole} ·{' '}
                    {relativeTime(entry.createdAt)}
                  </span>
                </span>
              </li>
            ))}
            {(activityData?.items.length ?? 0) === 0 && (
              <li className="py-10 text-center text-[13px] text-muted">No changes recorded yet. Edits, sign-offs and new items appear here.</li>
            )}
          </ul>
        </div>
      )}

      {tab === 'github' && <GitHubProject projectId={project.id} />}

      <ProjectForm open={editing} onClose={() => setEditing(false)} initial={project} />
      <WorkItemForm
        open={Boolean(itemForm)}
        onClose={() => setItemForm(null)}
        defaults={{ projectId: project.id, sprintId: itemForm?.sprintId ?? null, status: itemForm?.status }}
      />
      <WorkItemForm open={Boolean(editItem)} onClose={() => setEditItem(null)} initial={editItem ?? undefined} />
      <SprintForm open={Boolean(sprintForm)} onClose={() => setSprintForm(null)} projectId={project.id} initial={sprintForm?.sprint} />
      <RiskForm open={Boolean(riskForm)} onClose={() => setRiskForm(null)} initial={riskForm?.risk} defaults={{ projectId: project.id }} />
      <MeetingForm open={Boolean(meetingForm)} onClose={() => setMeetingForm(null)} projectId={project.id} initial={meetingForm?.meeting} />
      <DocumentDrawer id={docId} onClose={() => setDocId(null)} />
      <AiImportDialog
        open={aiImportOpen}
        onClose={() => setAiImportOpen(false)}
        projectId={project.id}
        projectName={project.name}
        attachments={data?.attachments ?? []}
        aiEnabled={Boolean(me?.capabilities.ai)}
      />
      <AiDocumentDialog
        open={aiDocOpen}
        onClose={() => setAiDocOpen(false)}
        projectId={project.id}
        projectName={project.name}
        attachments={data?.attachments ?? []}
        aiEnabled={Boolean(me?.capabilities.ai)}
        onOpenDocument={(documentId) => {
          setDocId(documentId)
          setTab('documents')
        }}
      />
      <AiFollowUpDialog
        open={Boolean(followUpMeeting)}
        onClose={() => setFollowUpMeeting(null)}
        projectId={project.id}
        source={followUpMeeting ? { meetingId: followUpMeeting.id, label: followUpMeeting.title } : null}
        aiEnabled={Boolean(me?.capabilities.ai)}
      />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Delete this project?"
        description="Its backlog, sprints, documents, risks, meetings and attachments are removed too. This cannot be undone."
        confirmLabel="Delete project"
      />
    </div>
  )
}
