import { Layers, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'

import { WorkItemBoard } from '../components/board'
import { WorkItemForm } from '../components/forms'
import { Badge, Button, PageHeader, Select, Skeleton } from '../components/ui'
import { api, useApiMutation, useItems, useProjects } from '../lib/api'
import { ITEM_STATUSES, type ItemStatus, type WorkItem } from '../../shared/types'

export function Board() {
  const [params, setParams] = useSearchParams()
  const projectId = params.get('project') ?? ''
  const { data: projects } = useProjects({})
  const { data, isLoading } = useItems({ projectId: projectId || undefined })
  const [creating, setCreating] = useState<ItemStatus | null>(null)
  const [editing, setEditing] = useState<WorkItem | null>(null)

  const move = useApiMutation(
    (input: { id: string; status: ItemStatus }) => api(`/items/${input.id}`, { method: 'PATCH', json: { status: input.status } }),
    ['items', 'project', 'projects', 'overview'],
  )

  const items = data?.items ?? []
  const points = items.reduce((sum, item) => sum + (item.status === 'done' ? 0 : item.points), 0)

  return (
    <div className="mx-auto max-w-[1400px] p-5 sm:p-8">
      <PageHeader
        title="Delivery board"
        subtitle={data ? `${items.length} items · ${points} points still open` : undefined}
        actions={
          <Button variant="primary" onClick={() => setCreating('backlog')}>
            <Plus />
            New item
          </Button>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Select value={projectId} onChange={(e) => setParams(e.target.value ? { project: e.target.value } : {})} className="w-[280px]">
          <option value="">All projects</option>
          {projects?.items.map((project) => (
            <option key={project.id} value={project.id}>
              {project.code} · {project.name}
            </option>
          ))}
        </Select>
        {ITEM_STATUSES.map((status) => (
          <Badge key={status.key} tone={status.tone}>
            {status.label} {items.filter((item) => item.status === status.key).length}
          </Badge>
        ))}
      </div>

      {isLoading ? (
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[320px] rounded-card" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 flex flex-col items-center text-center">
          <span className="grid size-12 place-items-center rounded-card bg-surface-2 text-muted">
            <Layers className="size-5" />
          </span>
          <p className="mt-3 text-[15px] font-medium">No items here yet</p>
          <p className="mt-1 max-w-sm text-[13.5px] text-muted">Add user stories to a project backlog; they appear on this board by status.</p>
          <Button variant="primary" className="mt-4" onClick={() => setCreating('backlog')}>
            <Plus />
            New item
          </Button>
        </div>
      ) : (
        <div className="mt-5">
          <WorkItemBoard
            items={items}
            showProject
            onMove={(id, status) => move.mutate({ id, status })}
            onOpen={(id) => setEditing(items.find((item) => item.id === id) ?? null)}
            onAdd={(status) => setCreating(status)}
          />
        </div>
      )}

      <WorkItemForm
        open={Boolean(creating)}
        onClose={() => setCreating(null)}
        defaults={{ projectId: projectId || undefined, status: creating ?? 'backlog' }}
      />
      <WorkItemForm open={Boolean(editing)} onClose={() => setEditing(null)} initial={editing ?? undefined} />
    </div>
  )
}
