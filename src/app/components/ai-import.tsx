import { FileText, Sparkles, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api, uploadAttachment, useInvalidate } from '../lib/api'
import { isAiSource } from '../lib/ai-source'
import { cx } from '../lib/cx'
import { fileSize } from '../lib/format'
import {
  ITEM_TYPES,
  PRIORITIES,
  type AiImportApplyResult,
  type AiImportItem,
  type AiImportResult,
  type AiImportRisk,
  type Attachment,
} from '../../shared/types'
import { Badge, Button, Checkbox, Dialog, Textarea, useToast } from './ui'

const typeTone = { epic: 'accent', story: 'info', task: 'neutral', bug: 'danger' } as const
const priorityTone = { must: 'warning', should: 'info', could: 'neutral', wont: 'neutral' } as const
const confidenceTone = { high: 'success', medium: 'warning', low: 'neutral' } as const
const MIN_NOTES = 40
const MAX_NOTES = 200_000

const typeLabel = (type: AiImportItem['type']) => ITEM_TYPES.find((entry) => entry.key === type)?.label ?? type
const priorityLabel = (priority: AiImportItem['priority']) => PRIORITIES.find((entry) => entry.key === priority)?.label ?? priority

export function AiImportDialog({
  open,
  onClose,
  projectId,
  projectName,
  attachments,
  aiEnabled,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  projectName: string
  attachments: Attachment[]
  aiEnabled: boolean
}) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const inputRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<'paste' | 'file'>('paste')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [result, setResult] = useState<AiImportResult | null>(null)
  const [sourceName, setSourceName] = useState('')
  const [selectedItems, setSelectedItems] = useState<Set<number>>(() => new Set())
  const [selectedRisks, setSelectedRisks] = useState<Set<number>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) return
    setMode('paste')
    setNotes('')
    setFile(null)
    setSelectedId(null)
    setResult(null)
    setSourceName('')
    setSelectedItems(new Set())
    setSelectedRisks(new Set())
    setError(null)
  }, [open])

  const usable = attachments.filter(isAiSource)
  const trimmedNotes = notes.trim()
  const ready = mode === 'paste' ? trimmedNotes.length >= MIN_NOTES : Boolean(file || selectedId)
  const allItems = result ? result.items.length > 0 && selectedItems.size === result.items.length : false
  const allRisks = result ? result.risks.length > 0 && selectedRisks.size === result.risks.length : false

  async function analyse() {
    setError(null)
    setBusy(true)
    try {
      let payload: { attachmentId: string } | { text: string }
      if (mode === 'paste') {
        if (trimmedNotes.length < MIN_NOTES) throw new Error('Paste at least a few lines of notes first.')
        payload = { text: trimmedNotes }
      } else {
        let attachmentId = selectedId
        if (file) {
          const uploaded = await uploadAttachment(file, { projectId })
          attachmentId = uploaded.id
          setSelectedId(uploaded.id)
          setFile(null)
          await invalidate('project')
        }
        if (!attachmentId) throw new Error('Choose a PDF or text file first.')
        payload = { attachmentId }
      }
      const response = await api<{ result: AiImportResult; source: { name: string } }>(`/ai/projects/${projectId}/extract`, {
        method: 'POST',
        json: payload,
      })
      if (!response?.result) throw new Error('The server returned no suggestions. Try again.')
      setResult(response.result)
      setSourceName(response.source.name)
      setSelectedItems(new Set(response.result.items.map((_, index) => index)))
      setSelectedRisks(new Set(response.result.risks.map((_, index) => index)))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not analyse the document.')
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    if (!result) return
    setApplying(true)
    setError(null)
    try {
      const response = await api<AiImportApplyResult>(`/ai/projects/${projectId}/apply`, {
        method: 'POST',
        json: {
          items: result.items.filter((_, index) => selectedItems.has(index)),
          risks: result.risks.filter((_, index) => selectedRisks.has(index)),
        },
      })
      await invalidate('project', 'items', 'risks', 'projects', 'overview', 'activity')
      const added = [
        response.itemsAdded > 0 ? `${response.itemsAdded} item${response.itemsAdded === 1 ? '' : 's'}` : '',
        response.risksAdded > 0 ? `${response.risksAdded} risk${response.risksAdded === 1 ? '' : 's'}` : '',
      ].filter(Boolean)
      const skipped = response.duplicatesSkipped > 0 ? `; ${response.duplicatesSkipped} duplicate${response.duplicatesSkipped === 1 ? '' : 's'} skipped` : ''
      toast(`${added.length ? `Added ${added.join(' and ')}` : 'Nothing new to add'}${skipped}`)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the selected suggestions.')
    } finally {
      setApplying(false)
    }
  }

  function toggleSet(setter: (next: Set<number>) => void, current: Set<number>, index: number) {
    const next = new Set(current)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setter(next)
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Import from a document or notes"
      description={`Extract board items and risks for ${projectName} from a project document or notes you paste.`}
      width={780}
      footer={
        result ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={apply} loading={applying} disabled={selectedItems.size === 0 && selectedRisks.size === 0}>
              Add selected ({selectedItems.size + selectedRisks.size})
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={analyse} loading={busy} disabled={!aiEnabled || !ready}>
              {busy ? 'Reading source' : 'Analyse source'}
            </Button>
          </>
        )
      }
    >
      {!aiEnabled && (
        <div className="mb-4 rounded-control border border-warning/30 bg-warning-soft p-3 text-[13px] leading-relaxed text-warning">
          AI import is not configured. Add <span className="font-mono">GEMINI_API_KEY</span> to the server environment and restart the app.
        </div>
      )}

      {/* Pinned to the top of the scrolling body so a failure is never left
          below the fold, where it looks like nothing happened. */}
      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="sticky top-0 z-10 mb-4 rounded-control border border-danger/25 bg-danger-soft px-3 py-2 text-[12.5px] leading-relaxed text-danger"
        >
          {error}
        </div>
      )}

      {!result && (
        <div className="flex flex-col gap-5">
          <div className="inline-flex w-fit rounded-full border border-line p-0.5 text-[12.5px]">
            <button
              type="button"
              onClick={() => setMode('paste')}
              className={cx('rounded-full px-3 py-1.5 transition-colors', mode === 'paste' ? 'bg-accent text-white' : 'text-muted hover:text-fg')}
            >
              Paste notes
            </button>
            <button
              type="button"
              onClick={() => setMode('file')}
              className={cx('rounded-full px-3 py-1.5 transition-colors', mode === 'file' ? 'bg-accent text-white' : 'text-muted hover:text-fg')}
            >
              Upload file
            </button>
          </div>

          {mode === 'paste' && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium">Your notes</span>
              <Textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={MAX_NOTES}
                placeholder="Paste meeting minutes, an email thread, a status update, a requirements list or notes from a call…"
                className="min-h-[220px] text-[13px] leading-relaxed"
              />
              <span className="text-[11.5px] text-faint">
                {notes.length.toLocaleString()} / {MAX_NOTES.toLocaleString()} characters. Plain text is enough; headings and speaker names help
                Gemini attribute each item.
              </span>
            </label>
          )}

          {mode === 'file' && (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={inputRef}
                  type="file"
                  className="hidden"
                  tabIndex={-1}
                  accept=".pdf,.txt,.md,.csv,.json,application/pdf,text/plain"
                  onChange={(event) => {
                    const next = event.target.files?.[0] ?? null
                    setFile(next)
                    if (next) setSelectedId(null)
                    event.target.value = ''
                  }}
                />
                <Button onClick={() => inputRef.current?.click()} disabled={!aiEnabled}>
                  <Upload />
                  Choose PDF or text file
                </Button>
                {file && (
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted">
                    <FileText className="size-3.5 shrink-0" />
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 text-faint">{fileSize(file.size)}</span>
                  </span>
                )}
              </div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                PDF preserves tables and page layout best. Save Word documents as PDF first. The file is sent to Google Gemini for extraction; the API
                key stays on the server.
              </p>
            </div>
          )}

          {mode === 'file' && usable.length > 0 && (
            <div>
              <p className="text-[12.5px] font-medium text-muted">Or use a file already attached to this project</p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {usable.map((attachment) => (
                  <li key={attachment.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(attachment.id)
                        setFile(null)
                      }}
                      className={cx(
                        'flex w-full items-center gap-3 rounded-control border px-3 py-2 text-left transition-colors',
                        selectedId === attachment.id ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-surface-2',
                      )}
                    >
                      <FileText className="size-4 shrink-0 text-muted" />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{attachment.name}</span>
                      <span className="shrink-0 text-[12px] tabular-nums text-faint">{fileSize(attachment.size)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-control border border-line bg-bg/50 p-3 text-[12.5px] leading-relaxed text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <Sparkles className="size-3.5" />
              Review before adding
            </span>
            <p className="mt-1">
              Gemini proposes items and risks with a source reference. Nothing is added, signed or sent to a client until you select it and press Add
              selected.
            </p>
          </div>
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-5">
          <div className="rounded-control border border-line bg-bg/50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">Review</Badge>
              <span className="text-[12px] text-faint">from {sourceName}</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-fg/90">{result.summary}</p>
            <p className="mt-2 text-[12px] text-muted">
              Check each suggestion against the source. AI extraction can miss or misread a commitment.
            </p>
          </div>

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[13.5px] font-semibold">Backlog items ({result.items.length})</h3>
              {result.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedItems(allItems ? new Set() : new Set(result.items.map((_, index) => index)))}
                  className="text-[12px] text-accent hover:underline"
                >
                  {allItems ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {result.items.map((item, index) => (
                <li key={`${item.title}-${index}`} className="rounded-control border border-line">
                  <label className="flex cursor-pointer items-start gap-3 p-3">
                    <Checkbox
                      className="mt-0.5"
                      checked={selectedItems.has(index)}
                      onChange={() => toggleSet(setSelectedItems, selectedItems, index)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={typeTone[item.type]}>{typeLabel(item.type)}</Badge>
                        <span className="text-[13.5px] font-medium">{item.title}</span>
                        <Badge tone={priorityTone[item.priority]}>{priorityLabel(item.priority)}</Badge>
                        {item.points > 0 && <span className="text-[12px] tabular-nums text-faint">{item.points} pts</span>}
                        <Badge tone={confidenceTone[item.confidence]}>{item.confidence} confidence</Badge>
                      </div>
                      {item.description && <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted">{item.description}</p>}
                      {item.acceptance && (
                        <p className="mt-1.5 text-[12px] leading-relaxed text-faint">
                          <span className="font-medium text-muted">Acceptance:</span> {item.acceptance}
                        </p>
                      )}
                      <p className="mt-1.5 text-[11.5px] text-faint">Source: {item.source}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
            {result.items.length === 0 && <p className="mt-2 text-[12.5px] text-faint">No board items were found.</p>}
          </section>

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[13.5px] font-semibold">Risks and issues ({result.risks.length})</h3>
              {result.risks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedRisks(allRisks ? new Set() : new Set(result.risks.map((_, index) => index)))}
                  className="text-[12px] text-accent hover:underline"
                >
                  {allRisks ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {result.risks.map((risk: AiImportRisk, index) => (
                <li key={`${risk.title}-${index}`} className="rounded-control border border-line">
                  <label className="flex cursor-pointer items-start gap-3 p-3">
                    <Checkbox
                      className="mt-0.5"
                      checked={selectedRisks.has(index)}
                      onChange={() => toggleSet(setSelectedRisks, selectedRisks, index)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={risk.kind === 'issue' ? 'danger' : 'warning'}>{risk.kind === 'issue' ? 'Issue' : 'Risk'}</Badge>
                        <span className="text-[13.5px] font-medium">{risk.title}</span>
                        <span className="text-[12px] tabular-nums text-faint">
                          L{risk.likelihood}/I{risk.impact} = {risk.likelihood * risk.impact}
                        </span>
                        <Badge tone={confidenceTone[risk.confidence]}>{risk.confidence} confidence</Badge>
                      </div>
                      {risk.mitigation && <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted">{risk.mitigation}</p>}
                      <p className="mt-1.5 text-[11.5px] text-faint">Source: {risk.source}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
            {result.risks.length === 0 && <p className="mt-2 text-[12.5px] text-faint">No risks were found.</p>}
          </section>
        </div>
      )}

      {busy && <p className="mt-4 text-[12.5px] text-muted">Gemini is reading the source. This can take up to a minute.</p>}
    </Dialog>
  )
}
