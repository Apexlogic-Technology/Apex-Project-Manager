import { Bell } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { useNotifications } from '../lib/api'
import { Badge, Card, Skeleton } from './ui'
import type { NotificationItem } from '../../shared/types'

const toneOf = (kind: NotificationItem['kind']) => (kind === 'signoff' ? 'info' : kind === 'renewal' ? 'warning' : 'danger')
const labelOf = (kind: NotificationItem['kind']) => (kind === 'signoff' ? 'Sign-off' : kind === 'renewal' ? 'Renewal' : 'Invoice')

/** Header bell: one place for sign-offs, renewals and overdue invoices. */
export function NotificationBell() {
  const { data, isLoading } = useNotifications()
  const [open, setOpen] = useState(false)
  const items = data?.items ?? []

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={items.length ? `Notifications (${items.length})` : 'Notifications'}
        title="Notifications"
        onClick={() => setOpen((value) => !value)}
        className="relative grid size-8 shrink-0 place-items-center rounded-tile text-muted transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <Bell className="size-4" />
        {items.length > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[9.5px] font-semibold tabular-nums text-white">
            {items.length}
          </span>
        )}
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close notifications" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute bottom-10 left-0 z-50 w-[290px]">
            <Card className="overflow-hidden p-0 shadow-dialog">
              <div className="border-b border-line px-3 py-2">
                <p className="text-[12.5px] font-semibold">Notifications</p>
                <p className="text-[11px] text-faint">Sign-offs, renewals and overdue invoices</p>
              </div>
              {isLoading ? (
                <div className="p-3">
                  <Skeleton className="h-10" />
                </div>
              ) : items.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12px] text-muted">You are all caught up.</p>
              ) : (
                <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link to={item.to} onClick={() => setOpen(false)} className="block px-3 py-2.5 transition-colors hover:bg-surface-2/50">
                        <div className="flex items-center gap-2">
                          <Badge tone={toneOf(item.kind)}>{labelOf(item.kind)}</Badge>
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{item.title}</span>
                        </div>
                        <p className="mt-0.5 truncate text-[11.5px] text-faint">{item.detail}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
