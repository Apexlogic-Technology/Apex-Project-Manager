import { FileText, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api, useInvalidate } from '../lib/api'
import { isAiSource } from '../lib/ai-source'
import { fileSize } from '../lib/format'
import { DOC_KINDS, phaseMeta, type AiDocumentDraft, type Attachment, type ProjectDocument } from '../../shared/types'
import { Badge, Button, Dialog, Select, Textarea, useToast } from './ui'

const statusTone = { draft: 'neutral', in_review: 'warning', approved: 'info', signed: 'success' } as const

export function AiDocumentDialog({
  open,
  onClose,
  projectId,
  projectName,
  attachments,
  aiEnabled,
  onOpenDocument,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  projectName: string
  attachments: Attachment[]
  aiEnabled: boolean
  onOpenDocument: (id: string) => void
}) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const requestId = useRef(0)
  const [kind, setKind] = useState('charter')
  const [sourceId, setSourceId] = useState('')
  const [draft, setDraft] = useState<AiDocumentDraft | null>(null)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) return
    requestId.current += 1
    setDraft(null)
    setBody('')
    setError(null)
    setBusy(false)
    setApplying(false)
  }, [open])

  const usable = attachments.filter(isAiSource)
  const locked = draft?.existing && draft.existing.status !== 'draft'

  async function prepare() {
    const request = ++requestId.current
    setBusy(true)
    setError(null)
    try {
      const response = await api<{ draft: AiDocumentDraft }>(`/ai/projects/${projectId}/document-draft`, {
        method: 'POST',
        json: { kind, attachmentId: sourceId || undefined },
      })
      if (request !== requestId.current) return
      setDraft(response.draft)
      setBody(response.draft.body)
    } catch (caught) {
      if (request === requestId.current) setError(caught instanceof Error ? caught.message : 'Could not prepare the document.')
    } finally {
      if (request === requestId.current) setBusy(false)
    }
  }

  async function apply() {
    const request = ++requestId.current
    setApplying(true)
    setError(null)
    try {
      const response = await api<{ document: ProjectDocument | null }>(`/ai/projects/${projectId}/document-apply`, {
        method: 'POST',
        json: { kind, body },
      })
      if (request !== requestId.current) return
      await invalidate('project', 'documents', 'document', 'overview', 'activity')
      toast(draft?.existing ? 'Draft replaced' : 'Draft created')
      if (response.document) onOpenDocument(response.document.id)
      onClose()
    } catch (caught) {
      if (request === requestId.current) setError(caught instanceof Error ? caught.message : 'Could not save the draft.')
    } finally {
      if (request === requestId.current) setApplying(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Prepare a document with AI"
      description={`Complete an existing template for ${projectName} from project data and an optional source document.`}
      width={820}
      footer={
        draft ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={apply} loading={applying} disabled={Boolean(locked) || body.trim().length < 20}>
              {draft.existing ? 'Replace draft' : 'Create draft'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={prepare} loading={busy} disabled={!aiEnabled}>
              {busy ? 'Preparing' : 'Prepare draft'}
            </Button>
          </>
        )
      }
    >
      {!aiEnabled && (
        <div className="mb-4 rounded-control border border-warning/30 bg-warning-soft p-3 text-[13px] leading-relaxed text-warning">
          AI drafting is not configured. Ask a workspace owner or admin to add a provider in Settings → Integrations.
        </div>
      )}

      {!draft && (
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Document</span>
            <Select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value)
                setDraft(null)
                setBody('')
              }}
            >
              {DOC_KINDS.map((entry) => (
                <option key={entry.key} value={entry.key}>
                  {phaseMeta(entry.phase).label} · {entry.label}
                </option>
              ))}
            </Select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Source document (optional)</span>
            <Select value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
              <option value="">Project records only</option>
              {usable.map((attachment) => (
                <option key={attachment.id} value={attachment.id}>
                  {attachment.name}
                </option>
              ))}
            </Select>
            <span className="text-[12px] leading-relaxed text-faint">
              PDF preserves tables and layout best. The existing template is the scaffold; the source only supplies facts.
            </span>
          </label>

          {sourceId && usable.find((attachment) => attachment.id === sourceId) && (
            <p className="inline-flex items-center gap-2 rounded-control border border-line bg-bg/50 px-3 py-2 text-[12.5px] text-muted">
              <FileText className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{usable.find((attachment) => attachment.id === sourceId)?.name}</span>
              <span className="shrink-0 text-faint">{fileSize(usable.find((attachment) => attachment.id === sourceId)?.size ?? 0)}</span>
            </p>
          )}

          <div className="rounded-control border border-line bg-bg/50 p-3 text-[12.5px] leading-relaxed text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <Sparkles className="size-3.5" />
              Template first, AI second
            </span>
            <p className="mt-1">
              The configured provider receives the document your app already generates and fills the gaps from the source. It does not replace the template with a
              free-form contract, and nothing is signed or sent to the client.
            </p>
          </div>
        </div>
      )}

      {draft && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-bg/50 px-3 py-2">
            <Badge tone="accent">{draft.title}</Badge>
            {draft.existing ? (
              <>
                <Badge tone={statusTone[draft.existing.status]}>{draft.existing.status.replace('_', ' ')}</Badge>
                <span className="text-[12px] text-muted">This will replace the existing draft body.</span>
              </>
            ) : (
              <span className="text-[12px] text-muted">This will create a new draft document.</span>
            )}
            {sourceId && <span className="ml-auto text-[12px] text-faint">with {usable.find((attachment) => attachment.id === sourceId)?.name}</span>}
          </div>

          {locked && (
            <div className="rounded-control border border-warning/30 bg-warning-soft p-3 text-[12.5px] leading-relaxed text-warning">
              This document is {draft.existing?.status.replace('_', ' ')}. Move it back to draft before replacing its body. You can still review the
              generated preview.
            </div>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Draft body</span>
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              maxLength={40_000}
              className="min-h-[420px] font-mono text-[12.5px] leading-relaxed"
            />
            <span className="text-[11.5px] text-faint">{body.length.toLocaleString()} / 40,000 characters. Edit before saving.</span>
          </label>

          <div className="rounded-control border border-warning/30 bg-warning-soft p-3 text-[12.5px] leading-relaxed text-warning">
            Check every fact against the source and project record. AI drafts are not legal advice and are never auto-approved or sent for signature.
          </div>
        </div>
      )}

      {error && <p className="mt-4 rounded-control border border-danger/20 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}
      {busy && <p className="mt-4 text-[12.5px] text-muted">The configured AI provider is completing the template. This can take up to a minute.</p>}
    </Dialog>
  )
}
