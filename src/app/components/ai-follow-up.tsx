import { Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api, useInvalidate } from '../lib/api'
import {
  ITEM_TYPES,
  PRIORITIES,
  type AiDecision,
  type AiFollowUpApplyResult,
  type AiFollowUpResult,
  type AiImportItem,
  type AiImportRisk,
} from '../../shared/types'
import { Badge, Button, Checkbox, Dialog, useToast } from './ui'

const typeTone = { epic: 'accent', story: 'info', task: 'neutral', bug: 'danger' } as const
const priorityTone = { must: 'warning', should: 'info', could: 'neutral', wont: 'neutral' } as const
const confidenceTone = { high: 'success', medium: 'warning', low: 'neutral' } as const

const typeLabel = (type: AiImportItem['type']) => ITEM_TYPES.find((entry) => entry.key === type)?.label ?? type
const priorityLabel = (priority: AiImportItem['priority']) => PRIORITIES.find((entry) => entry.key === priority)?.label ?? priority

export type FollowUpSource = {
  meetingId?: string
  documentId?: string
  label: string
}

export function AiFollowUpDialog({
  open,
  onClose,
  projectId,
  source,
  aiEnabled,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  source: FollowUpSource | null
  aiEnabled: boolean
}) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [result, setResult] = useState<AiFollowUpResult | null>(null)
  const [sourceLabel, setSourceLabel] = useState('')
  const [selectedItems, setSelectedItems] = useState<Set<number>>(() => new Set())
  const [selectedRisks, setSelectedRisks] = useState<Set<number>>(() => new Set())
  const [selectedDecisions, setSelectedDecisions] = useState<Set<number>>(() => new Set())
  const [busy, setBusy] = useState(false)
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const meetingId = source?.meetingId
  const documentId = source?.documentId

  useEffect(() => {
    if (!open) {
      setResult(null)
      setSourceLabel('')
      setSelectedItems(new Set())
      setSelectedRisks(new Set())
      setSelectedDecisions(new Set())
      setError(null)
      setBusy(false)
      setApplying(false)
    }
  }, [open])

  useEffect(() => {
    if (!open || (!meetingId && !documentId) || !aiEnabled) return
    let cancelled = false
    setBusy(true)
    setError(null)
    setResult(null)
    api<{ result: AiFollowUpResult; source: { label: string } }>(`/ai/projects/${projectId}/follow-ups/extract`, {
      method: 'POST',
      json: { meetingId, documentId },
    })
      .then((response) => {
        if (cancelled) return
        setResult(response.result)
        setSourceLabel(response.source.label)
        setSelectedItems(new Set(response.result.items.map((_, index) => index)))
        setSelectedRisks(new Set(response.result.risks.map((_, index) => index)))
        setSelectedDecisions(new Set(response.result.decisions.map((_, index) => index)))
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not extract follow-ups.')
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, projectId, aiEnabled, meetingId, documentId])

  const allItems = result ? result.items.length > 0 && selectedItems.size === result.items.length : false
  const allRisks = result ? result.risks.length > 0 && selectedRisks.size === result.risks.length : false
  const allDecisions = result ? result.decisions.length > 0 && selectedDecisions.size === result.decisions.length : false
  const selectedTotal = selectedItems.size + selectedRisks.size + selectedDecisions.size

  async function apply() {
    if (!result) return
    setApplying(true)
    setError(null)
    try {
      const response = await api<AiFollowUpApplyResult>(`/ai/projects/${projectId}/follow-ups/apply`, {
        method: 'POST',
        json: {
          items: result.items.filter((_, index) => selectedItems.has(index)),
          risks: result.risks.filter((_, index) => selectedRisks.has(index)),
          decisions: result.decisions.filter((_, index) => selectedDecisions.has(index)),
          sourceLabel,
        },
      })
      await invalidate('project', 'items', 'risks', 'documents', 'document', 'projects', 'overview', 'activity')
      const added = [
        response.itemsAdded > 0 ? `${response.itemsAdded} item${response.itemsAdded === 1 ? '' : 's'}` : '',
        response.risksAdded > 0 ? `${response.risksAdded} risk${response.risksAdded === 1 ? '' : 's'}` : '',
        response.decisionsAdded > 0 ? `${response.decisionsAdded} decision${response.decisionsAdded === 1 ? '' : 's'}` : '',
      ].filter(Boolean)
      const skipped = response.duplicatesSkipped > 0 ? `${response.duplicatesSkipped} duplicate${response.duplicatesSkipped === 1 ? '' : 's'} skipped` : ''
      const issue = response.decisionIssue ?? ''
      toast([added.length ? `Added ${added.join(', ')}` : 'Nothing new to add', skipped, issue].filter(Boolean).join('; '))
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the selected follow-ups.')
    } finally {
      setApplying(false)
    }
  }

  function toggle(setter: (next: Set<number>) => void, current: Set<number>, index: number) {
    const next = new Set(current)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    setter(next)
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Extract follow-ups"
      description={source ? `Actions, risks and decisions from ${source.label}.` : 'Choose a meeting or document first.'}
      width={820}
      footer={
        result ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" onClick={apply} loading={applying} disabled={selectedTotal === 0}>
              Add selected ({selectedTotal})
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {!aiEnabled && (
        <div className="rounded-control border border-warning/30 bg-warning-soft p-3 text-[13px] leading-relaxed text-warning">
          AI follow-ups are not configured. Ask a workspace owner or admin to add a provider in Settings → Integrations.
        </div>
      )}

      {busy && <p className="text-[13px] text-muted">The configured AI provider is reading {source?.label ?? 'the source'}. This can take up to a minute.</p>}
      {error && <p className="rounded-control border border-danger/20 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}

      {result && (
        <div className="flex flex-col gap-5">
          <div className="rounded-control border border-line bg-bg/50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">Review</Badge>
              <span className="text-[12px] text-faint">from {sourceLabel}</span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-fg/90">{result.summary}</p>
            <p className="mt-2 text-[12px] text-muted">
              Check every entry against the source. Only selected entries are added. Decisions append to the draft Decision Log.
            </p>
          </div>

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[13.5px] font-semibold">Follow-up actions ({result.items.length})</h3>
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
                    <Checkbox className="mt-0.5" checked={selectedItems.has(index)} onChange={() => toggle(setSelectedItems, selectedItems, index)} />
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
            {result.items.length === 0 && <p className="mt-2 text-[12.5px] text-faint">No follow-up actions were found.</p>}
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
                    <Checkbox className="mt-0.5" checked={selectedRisks.has(index)} onChange={() => toggle(setSelectedRisks, selectedRisks, index)} />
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
            {result.risks.length === 0 && <p className="mt-2 text-[12.5px] text-faint">No risks or issues were found.</p>}
          </section>

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[13.5px] font-semibold">Decisions ({result.decisions.length})</h3>
              {result.decisions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDecisions(allDecisions ? new Set() : new Set(result.decisions.map((_, index) => index)))}
                  className="text-[12px] text-accent hover:underline"
                >
                  {allDecisions ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>
            <ul className="mt-2 flex flex-col gap-2">
              {result.decisions.map((decision: AiDecision, index) => (
                <li key={`${decision.decision}-${index}`} className="rounded-control border border-line">
                  <label className="flex cursor-pointer items-start gap-3 p-3">
                    <Checkbox
                      className="mt-0.5"
                      checked={selectedDecisions.has(index)}
                      onChange={() => toggle(setSelectedDecisions, selectedDecisions, index)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="accent">Decision</Badge>
                        <span className="text-[13.5px] font-medium">{decision.decision}</span>
                        {decision.owner && <span className="text-[12px] text-faint">Owner: {decision.owner}</span>}
                        <Badge tone={confidenceTone[decision.confidence]}>{decision.confidence} confidence</Badge>
                      </div>
                      {decision.context && <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted">{decision.context}</p>}
                      <p className="mt-1.5 text-[11.5px] text-faint">Source: {decision.source}</p>
                    </div>
                  </label>
                </li>
              ))}
            </ul>
            {result.decisions.length === 0 && <p className="mt-2 text-[12.5px] text-faint">No decisions were found.</p>}
          </section>

          <div className="rounded-control border border-line bg-bg/50 p-3 text-[12.5px] leading-relaxed text-muted">
            <span className="inline-flex items-center gap-1.5 font-medium text-fg">
              <Sparkles className="size-3.5" />
              Review before adding
            </span>
            <p className="mt-1">
              Decisions are appended only when the Decision Log is a draft. If it is in review, approved or signed, actions and risks still apply and
              the decisions are reported as skipped.
            </p>
          </div>
        </div>
      )}
    </Dialog>
  )
}
