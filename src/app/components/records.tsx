import { BadgeCheck, Download, FileText, Paperclip, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { api, uploadAttachment, useApiMutation, useDocument, useMe } from '../lib/api'
import { AiFollowUpDialog } from './ai-follow-up'
import { cx } from '../lib/cx'
import { fileSize, relativeTime } from '../lib/format'
import {
  DOCUMENT_STATUSES,
  PROJECT_PHASES,
  docMeta,
  documentsForPhase,
  phaseMeta,
  type Attachment,
  type DocumentStatus,
  type ProjectDocument,
  type ProjectPhase,
} from '../../shared/types'
import { Badge, Button, ConfirmDialog, Drawer, Field, Input, Select, Skeleton, Textarea, useToast } from './ui'

export const healthTone = { green: 'success', amber: 'warning', red: 'danger' } as const
export const healthLabel = { green: 'On track', amber: 'At risk', red: 'Off track' } as const

export function PhaseBadge({ phase }: { phase: ProjectPhase }) {
  const meta = phaseMeta(phase)
  return (
    <Badge tone={phase === 'closure' ? 'neutral' : phase === 'execution' ? 'accent' : 'info'}>
      P{meta.number} · {meta.label}
    </Badge>
  )
}

export function HealthBadge({ health }: { health: 'green' | 'amber' | 'red' }) {
  return (
    <Badge tone={healthTone[health]} dot>
      {healthLabel[health]}
    </Badge>
  )
}

export function DocumentBadge({ status }: { status: DocumentStatus }) {
  const meta = DOCUMENT_STATUSES.find((s) => s.key === status)
  return <Badge tone={meta?.tone ?? 'neutral'}>{meta?.label ?? status}</Badge>
}

// A deliberately small renderer: headings, bullets and paragraphs are enough
// for the living documents these screens produce.
export function DocBody({ body }: { body: string }) {
  const lines = body.split('\n')
  return (
    <div className="flex flex-col gap-1.5 text-[13.5px] leading-relaxed">
      {lines.map((line, index) => {
        if (!line.trim()) return <span key={index} className="h-1.5" />
        if (line.startsWith('### ')) return <h4 key={index} className="mt-2 text-[13px] font-semibold">{line.slice(4)}</h4>
        if (line.startsWith('## ')) return <h4 key={index} className="mt-3 text-[13.5px] font-semibold">{line.slice(3)}</h4>
        if (line.startsWith('# ')) return <h3 key={index} className="text-[16px] font-semibold tracking-tight">{line.slice(2)}</h3>
        if (line.startsWith('- ')) return <p key={index} className="flex gap-2 text-fg/90"><span className="text-faint">•</span><span>{line.slice(2)}</span></p>
        return <p key={index} className="text-fg/90">{line}</p>
      })}
    </div>
  )
}

export function AttachmentsPanel({ files, target }: { files: Attachment[]; target: { projectId?: string; documentId?: string } }) {
  const { data: me } = useMe()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const invalidate = ['project', 'document', 'documents', 'client']
  const upload = useApiMutation(
    (file: File) => uploadAttachment(file, { projectId: target.projectId, documentId: target.documentId }),
    invalidate,
    { onSuccess: () => toast('File attached') },
  )
  const remove = useApiMutation((id: string) => api(`/attachments/${id}`, { method: 'DELETE' }), invalidate)
  const enabled = me?.capabilities.files

  return (
    <div>
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold">Attachments</h3>
        {enabled ? (
          <>
            <input ref={inputRef} type="file" className="hidden" onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
            <Button size="sm" onClick={() => inputRef.current?.click()} loading={upload.isPending}>
              <Paperclip />
              Attach
            </Button>
          </>
        ) : (
          <span className="text-[12px] text-faint">Storage not connected</span>
        )}
      </div>
      {upload.error && <p className="mt-2 text-[12.5px] text-danger">{upload.error.message}</p>}
      <ul className="mt-2 flex flex-col gap-1.5">
        {files.map((file) => (
          <li key={file.id} className="group flex h-11 items-center gap-3 rounded-control border border-line px-3">
            <FileText className="size-4 shrink-0 text-muted" />
            <a href={`/api/attachments/${file.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[13px] hover:underline">
              {file.name}
            </a>
            <span className="text-[12px] tabular-nums text-faint">{fileSize(file.size)}</span>
            <a href={`/api/attachments/${file.id}?download`} aria-label="Download" className="grid size-7 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-fg">
              <Download className="size-3.5" />
            </a>
            <button
              type="button"
              aria-label="Delete file"
              onClick={() => remove.mutate(file.id)}
              className="grid size-7 place-items-center rounded-tile text-faint hover:bg-surface-2 hover:text-danger"
            >
              <Trash2 className="size-3.5" />
            </button>
          </li>
        ))}
        {files.length === 0 && enabled && <li className="py-4 text-center text-[12.5px] text-faint">No files yet</li>}
      </ul>
    </div>
  )
}

export function DocumentDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const toast = useToast()
  const { data, isLoading } = useDocument(id)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [followUpOpen, setFollowUpOpen] = useState(false)

  useEffect(() => {
    if (!id) setFollowUpOpen(false)
  }, [id])
  const [form, setForm] = useState({ title: '', owner: '', body: '', status: 'draft' as DocumentStatus })

  useEffect(() => {
    if (data?.document) {
      setForm({ title: data.document.title, owner: data.document.owner ?? '', body: data.document.body, status: data.document.status })
      setEditing(false)
    }
  }, [data?.document])

  const save = useApiMutation(
    (input: { title: string; owner: string; body: string; status: DocumentStatus }) => api(`/documents/${id}`, { method: 'PATCH', json: input }),
    ['document', 'documents', 'project', 'overview', 'client'],
    {
      onSuccess: () => {
        setEditing(false)
        toast('Document saved')
      },
    },
  )
  const signOff = useApiMutation(
    () => api(`/documents/${id}`, { method: 'PATCH', json: { status: 'signed' } }),
    ['document', 'documents', 'project', 'overview'],
    { onSuccess: () => toast('Signed off') },
  )
  const regenerate = useApiMutation(
    () => api<{ document: ProjectDocument }>(`/documents/${id}/regenerate`, { method: 'POST' }),
    ['document', 'documents', 'project', 'overview', 'client'],
    {
      onSuccess: () => {
        setEditing(false)
        toast('Draft rebuilt from project data')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const remove = useApiMutation(() => api(`/documents/${id}`, { method: 'DELETE' }), ['documents', 'project', 'overview'], {
    onSuccess: () => {
      setDeleting(false)
      onClose()
    },
  })

  const { data: me } = useMe()
  const gates = me?.gateDocuments ?? []
  const doc = data?.document
  const meta = doc ? docMeta(doc.kind) : null
  const canExtractFollowUps = Boolean(doc && doc.body.trim().length > 40)

  return (
    <>
      <Drawer
        open={Boolean(id)}
        onClose={onClose}
        title={doc?.title ?? 'Document'}
        width={640}
        header={
          doc && (
            <div className="flex min-w-0 items-center gap-2">
              <DocumentBadge status={doc.status} />
              <span className="truncate text-[13px] text-muted">{doc.projectName}</span>
              <div className="ml-auto flex items-center gap-1">
                {doc.status !== 'signed' && (
                  <Button variant="ghost" size="icon-sm" aria-label="Sign off" onClick={() => signOff.mutate(undefined)} loading={signOff.isPending}>
                    <BadgeCheck />
                  </Button>
                )}
                {doc.status !== 'signed' && doc.status !== 'approved' && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Regenerate from project data"
                    title="Rebuild this draft from the project's current records"
                    loading={regenerate.isPending}
                    onClick={() => {
                      if (window.confirm('Replace this document’s content with a fresh draft built from the project’s current records? Any edits here will be lost.')) {
                        regenerate.mutate(undefined)
                      }
                    }}
                  >
                    <RefreshCw />
                  </Button>
                )}
                {canExtractFollowUps && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Extract follow-ups"
                    title="Extract actions, decisions and risks"
                    onClick={() => setFollowUpOpen(true)}
                  >
                    <Sparkles />
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" aria-label="Edit document" onClick={() => setEditing((v) => !v)}>
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Delete document" onClick={() => setDeleting(true)}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          )
        }
      >
        {isLoading && <div className="p-5"><Skeleton className="h-64" /></div>}
        {doc && meta && (
          <div className="flex flex-col gap-5 p-5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[19px] font-semibold tracking-tight">{doc.title}</h2>
                {doc && gates.includes(doc.kind) && <Badge tone="warning">Phase gate</Badge>}
              </div>
              <p className="mt-1 text-[12.5px] text-muted">
                {phaseMeta(doc.phase).label} · {meta.label}
                {doc.owner ? ` · Owner ${doc.owner}` : ''} · updated {relativeTime(doc.updatedAt)}
                {doc.signedOffAt ? ` · signed ${relativeTime(doc.signedOffAt)}` : ''}
              </p>
              <Link to={`/projects/${doc.projectId}`} className="mt-1 inline-block text-[12.5px] text-accent hover:underline">
                Open project
              </Link>
            </div>

            {editing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  save.mutate(form)
                }}
                className="flex flex-col gap-3"
              >
                <div className="grid grid-cols-[1fr_150px] gap-3">
                  <Field label="Title">
                    <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                  </Field>
                  <Field label="Status">
                    <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as DocumentStatus })}>
                      {DOCUMENT_STATUSES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Owner">
                  <Input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} placeholder="Who keeps this current" />
                </Field>
                <Field label="Content" hint="Plain text with # headings and - bullets.">
                  <Textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className="min-h-[320px] font-mono text-[12.5px]" />
                </Field>
                {save.error && <p className="text-[13px] text-danger">{save.error.message}</p>}
                <div className="flex justify-end gap-2">
                  <Button onClick={() => setEditing(false)}>Cancel</Button>
                  <Button variant="primary" type="submit" loading={save.isPending}>
                    Save
                  </Button>
                </div>
              </form>
            ) : (
              <div className="rounded-card border border-line bg-bg/50 p-4">
                <DocBody body={doc.body} />
              </div>
            )}

            <AttachmentsPanel files={data.attachments} target={{ documentId: doc.id }} />
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Delete this document?"
        description="Its attachments are removed too. This cannot be undone."
      />
      <AiFollowUpDialog
        open={followUpOpen}
        onClose={() => setFollowUpOpen(false)}
        projectId={doc?.projectId ?? ''}
        source={doc ? { documentId: doc.id, label: doc.title } : null}
        aiEnabled={Boolean(me?.capabilities.ai)}
      />
    </>
  )
}

// The phase-by-phase document checklist that makes the process visible.
export function PhaseChecklist({
  projectId,
  documents,
  onOpen,
}: {
  projectId: string
  documents: ProjectDocument[]
  onOpen: (id: string) => void
}) {
  const toast = useToast()
  // The admin chooses which documents are gates; the catalog's `gate` flag is
  // only the default used until a workspace saves its own set.
  const { data: me } = useMe()
  const gates = me?.gateDocuments ?? []
  const create = useApiMutation(
    (input: { projectId: string; kind: string }) => api<{ document: ProjectDocument }>('/documents', { method: 'POST', json: input }),
    ['project', 'documents', 'overview'],
    {
      onSuccess: (result) => {
        toast('Document drafted from project data')
        onOpen(result.document.id)
      },
    },
  )

  return (
    <div className="flex flex-col gap-3">
      {PROJECT_PHASES.map((phase) => {
        const kinds = documentsForPhase(phase.key)
        const existing = documents.filter((doc) => doc.phase === phase.key)
        const missingGates = kinds.filter((kind) => gates.includes(kind.key) && !existing.some((doc) => doc.kind === kind.key))
        return (
          <section key={phase.key} className="rounded-card border border-line">
            <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
              <span className="grid size-6 place-items-center rounded-[8px] bg-surface-2 text-[11.5px] font-semibold text-muted">{phase.number}</span>
              <h3 className="text-[13.5px] font-semibold">{phase.label}</h3>
              <span className="text-[12px] text-faint">{phase.gate}</span>
              <span className="ml-auto text-[12px] tabular-nums text-muted">
                {existing.filter((doc) => doc.status === 'signed').length}/{kinds.length} signed off
              </span>
            </header>
            <ul className="divide-y divide-line">
              {kinds.map((kind) => {
                const doc = existing.find((entry) => entry.kind === kind.key)
                return (
                  <li key={kind.key} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                    <span className={cx('size-1.5 rounded-full', doc ? (doc.status === 'signed' ? 'bg-success' : doc.status === 'approved' ? 'bg-info' : 'bg-warning') : 'bg-line-strong')} />
                    <button
                      type="button"
                      onClick={() => doc && onOpen(doc.id)}
                      disabled={!doc}
                      className={cx('min-w-0 flex-1 truncate text-left text-[13px]', doc ? 'hover:underline' : 'text-faint')}
                    >
                      {kind.label}
                      {gates.includes(kind.key) && <span className="ml-1.5 text-[11px] font-medium text-warning">gate</span>}
                    </button>
                    {doc ? (
                      <DocumentBadge status={doc.status} />
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => create.mutate({ projectId, kind: kind.key })} loading={create.isPending}>
                        <Plus />
                        Create
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
            {missingGates.length > 0 && (
              <p className="border-t border-line px-4 py-2 text-[12px] text-warning">
                {missingGates.length} gate document{missingGates.length === 1 ? '' : 's'} still missing before this phase can close.
              </p>
            )}
            {documents.length === 0 && phase.number === 0 && <p className="border-t border-line px-4 py-2 text-[12px] text-faint">Nothing created yet — start with the Statement of Work.</p>}
          </section>
        )
      })}
    </div>
  )
}
