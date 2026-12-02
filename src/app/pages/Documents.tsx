import { FileText, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { DocumentBadge, DocumentDrawer } from '../components/records'
import { Badge, PageHeader, Select, Skeleton } from '../components/ui'
import { useDocuments, useMe, useProjects } from '../lib/api'
import { relativeTime } from '../lib/format'
import { DOCUMENT_STATUSES, DOC_KINDS, PROJECT_PHASES } from '../../shared/types'

export function Documents() {
  const [params, setParams] = useSearchParams()
  const docId = params.get('doc')
  const [phase, setPhase] = useState('')
  const [status, setStatus] = useState('')
  const [projectId, setProjectId] = useState('')
  const { data, isLoading } = useDocuments({ phase, status, projectId: projectId || undefined })
  const { data: projects } = useProjects({})
  // Gate documents are chosen by an admin in Settings, not fixed in the catalog.
  const { data: me } = useMe()
  const gates = me?.gateDocuments ?? []
  const items = data?.items ?? []

  return (
    <div className="mx-auto max-w-[1100px] p-5 sm:p-8">
      <PageHeader title="Documents" subtitle="Living delivery documents, grouped the way the process asks for them." />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-[260px]">
          <option value="">All projects</option>
          {projects?.items.map((project) => (
            <option key={project.id} value={project.id}>
              {project.code} · {project.name}
            </option>
          ))}
        </Select>
        <Select value={phase} onChange={(e) => setPhase(e.target.value)} className="w-[190px]">
          <option value="">All phases</option>
          {PROJECT_PHASES.map((p) => (
            <option key={p.key} value={p.key}>
              {p.number}. {p.label}
            </option>
          ))}
        </Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-[150px]">
          <option value="">Any status</option>
          {DOCUMENT_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[12.5px] text-muted">{items.length} documents</span>
      </div>

      {isLoading ? (
        <div className="mt-5 flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-control" />
          ))}
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-4">
          {PROJECT_PHASES.map((phaseMeta_) => {
            const phaseDocs = items.filter((doc) => doc.phase === phaseMeta_.key)
            if (phaseDocs.length === 0) return null
            const catalog = DOC_KINDS.filter((kind) => kind.phase === phaseMeta_.key)
            const signed = phaseDocs.filter((doc) => doc.status === 'signed').length
            return (
              <section key={phaseMeta_.key} className="rounded-card border border-line">
                <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                  <span className="grid size-6 place-items-center rounded-[8px] bg-surface-2 text-[11.5px] font-semibold text-muted">{phaseMeta_.number}</span>
                  <h2 className="text-[13.5px] font-semibold">{phaseMeta_.label}</h2>
                  <span className="text-[12px] text-faint">{catalog.length} in the phase catalogue</span>
                  <span className="ml-auto text-[12px] tabular-nums text-muted">
                    {signed} of {phaseDocs.length} signed
                  </span>
                </header>
                <ul className="divide-y divide-line">
                  {phaseDocs.map((doc) => {
                    return (
                      <li key={doc.id}>
                        <button
                          type="button"
                          onClick={() => setParams({ doc: doc.id })}
                          className="flex w-full flex-wrap items-center gap-2 px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60"
                        >
                          <span className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-muted">
                            <FileText className="size-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium">{doc.title}</span>
                            <span className="block truncate text-[12px] text-faint">
                              {doc.projectName ? (
                                <Link to={`/projects/${doc.projectId}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                                  {doc.projectName}
                                </Link>
                              ) : (
                                'Project'
                              )}
                              {doc.owner ? ` · ${doc.owner}` : ''} · updated {relativeTime(doc.updatedAt)}
                            </span>
                          </span>
                          {gates.includes(doc.kind) && <Badge tone="warning">Gate</Badge>}
                          <DocumentBadge status={doc.status} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
          {items.length === 0 && (
            <div className="flex flex-col items-center py-14 text-center">
              <span className="grid size-12 place-items-center rounded-card bg-surface-2 text-muted">
                <ShieldCheck className="size-5" />
              </span>
              <p className="mt-3 text-[15px] font-medium">No documents match</p>
              <p className="mt-1 max-w-sm text-[13.5px] text-muted">Open a project and use its Documents tab to create what the phase needs.</p>
            </div>
          )}
        </div>
      )}

      <DocumentDrawer id={docId} onClose={() => setParams({})} />
    </div>
  )
}
