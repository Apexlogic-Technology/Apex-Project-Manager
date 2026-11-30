import { DndContext, DragOverlay, PointerSensor, closestCorners, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { BookOpen, Bug, CheckSquare, Flag, GripVertical } from 'lucide-react'
import { useMemo, useState } from 'react'

import { cx } from '../lib/cx'
import { ITEM_STATUSES, ITEM_TYPES, type ItemStatus, type ItemType, type WorkItem } from '../../shared/types'
import { Avatar } from './ui'

const typeIcon: Record<ItemType, typeof Flag> = { epic: Flag, story: BookOpen, task: CheckSquare, bug: Bug }
const typeLabel = (type: ItemType) => ITEM_TYPES.find((t) => t.key === type)?.label ?? type
const statusTone = (status: ItemStatus) => ITEM_STATUSES.find((s) => s.key === status)?.tone ?? 'neutral'

export function WorkItemCard({ item, onOpen, showProject, overlay }: { item: WorkItem; onOpen?: () => void; showProject?: boolean; overlay?: boolean }) {
  const Icon = typeIcon[item.type] ?? BookOpen
  return (
    <article
      onClick={onOpen}
      className={cx(
        'rounded-[14px] border border-line bg-surface p-3 text-left shadow-card transition-[box-shadow,border-color] hover:border-line-strong',
        onOpen && 'cursor-pointer',
        overlay && 'rotate-[1.5deg] shadow-pop',
      )}
    >
      <div className="flex items-start gap-2">
        <span className={cx('mt-0.5 grid size-6 shrink-0 place-items-center rounded-[8px]', item.type === 'bug' ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-muted')}>
          <Icon className="size-3.5" />
        </span>
        <p className="line-clamp-2 flex-1 text-[13.5px] font-medium leading-snug">{item.title}</p>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {showProject && item.projectCode && (
          <span className="rounded-[6px] bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">{item.projectCode}</span>
        )}
        <span className="text-[11.5px] text-faint">{typeLabel(item.type)}</span>
        {item.points > 0 && <span className="text-[11.5px] tabular-nums text-faint">· {item.points} pts</span>}
        {item.assignee && (
          <span className="ml-auto flex items-center gap-1.5">
            <Avatar name={item.assignee} hue={200} size={20} />
          </span>
        )}
      </div>
    </article>
  )
}

function DraggableCard({ item, onOpen, showProject }: { item: WorkItem; onOpen?: () => void; showProject?: boolean }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
      {...attributes}
      {...listeners}
      className={cx('relative cursor-grab touch-none active:cursor-grabbing', isDragging && 'opacity-30')}
    >
      <WorkItemCard item={item} onOpen={onOpen} showProject={showProject} />
      <span className="absolute right-1.5 top-1.5 text-faint opacity-0 transition-opacity group-hover/col:opacity-100">
        <GripVertical className="size-3" />
      </span>
    </div>
  )
}

function Column({ status, items, onOpen, onAdd, showProject }: { status: ItemStatus; items: WorkItem[]; onOpen?: (id: string) => void; onAdd?: () => void; showProject?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  const meta = ITEM_STATUSES.find((s) => s.key === status)
  const points = items.reduce((sum, item) => sum + item.points, 0)
  return (
    <section className="group/col flex min-h-0 flex-col">
      <header className="flex h-9 items-center gap-2 px-1">
        <span className={cx('round size-2', status === 'done' ? 'bg-success' : status === 'review' ? 'bg-warning' : status === 'in_progress' ? 'bg-accent' : status === 'ready' ? 'bg-info' : 'bg-line-strong')} />
        <h2 className="text-[13px] font-semibold">{meta?.label}</h2>
        <span className="text-[12.5px] tabular-nums text-faint">{items.length}</span>
        <span className="ml-auto text-[12.5px] tabular-nums text-muted">{points} pts</span>
      </header>
      <div
        ref={setNodeRef}
        className={cx('flex min-h-[160px] flex-1 flex-col gap-2 rounded-card border border-dashed p-2 transition-colors', isOver ? 'border-accent/50 bg-accent-soft/40' : 'border-transparent bg-bg/70')}
      >
        {items.map((item) => (
          <DraggableCard key={item.id} item={item} onOpen={onOpen ? () => onOpen(item.id) : undefined} showProject={showProject} />
        ))}
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            className="flex h-9 items-center justify-center rounded-control text-[12.5px] text-faint transition-colors hover:bg-surface hover:text-fg"
          >
            + Add item
          </button>
        )}
      </div>
    </section>
  )
}

export function WorkItemBoard({
  items,
  onOpen,
  onMove,
  onAdd,
  showProject,
}: {
  items: WorkItem[]
  onOpen?: (id: string) => void
  onMove: (id: string, status: ItemStatus) => void
  onAdd?: (status: ItemStatus) => void
  showProject?: boolean
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const columns = useMemo(
    () => ITEM_STATUSES.map((status) => ({ status: status.key, items: items.filter((item) => item.status === status.key) })),
    [items],
  )
  const active = activeId ? items.find((item) => item.id === activeId) : undefined

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id))
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null)
    const status = event.over?.id as ItemStatus | undefined
    const item = items.find((entry) => entry.id === String(event.active.id))
    if (!status || !item || !ITEM_STATUSES.some((s) => s.key === status) || item.status === status) return
    onMove(item.id, status)
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {columns.map((column) => (
          <Column
            key={column.status}
            status={column.status}
            items={column.items}
            onOpen={onOpen}
            onAdd={onAdd ? () => onAdd(column.status) : undefined}
            showProject={showProject}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }}>{active && <WorkItemCard item={active} showProject={showProject} overlay />}</DragOverlay>
    </DndContext>
  )
}

export const statusBadgeTone = statusTone
export { typeLabel }
