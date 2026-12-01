import { LifeBuoy, MessagesSquare } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Avatar, Badge, Button, Textarea } from './ui'
import { cx } from '../lib/cx'
import { relativeTime } from '../lib/format'
import type { ThreadMessage, ThreadSummary } from '../../shared/types'

export const threadKindMeta = {
  chat: { label: 'Conversation', icon: MessagesSquare, tone: 'info' as const },
  ticket: { label: 'Support ticket', icon: LifeBuoy, tone: 'warning' as const },
}

export function ThreadRow({ thread, active, onSelect, showClient }: { thread: ThreadSummary; active: boolean; onSelect: () => void; showClient?: boolean }) {
  const meta = threadKindMeta[thread.kind]
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cx(
        'flex w-full flex-col gap-1 border-b border-line px-3.5 py-3 text-left transition-colors last:border-b-0',
        active ? 'bg-surface-2' : 'hover:bg-surface-2/50',
      )}
    >
      <span className="flex items-center gap-2">
        <meta.icon className="size-3.5 shrink-0 text-faint" />
        <span className={cx('min-w-0 flex-1 truncate text-[13px]', thread.unread ? 'font-semibold' : 'font-medium')}>{thread.subject}</span>
        {thread.unread > 0 && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-fg text-[10.5px] font-semibold text-white">{thread.unread}</span>}
        <span className="shrink-0 text-[11px] text-faint">{relativeTime(thread.lastMessageAt)}</span>
      </span>
      <span className="truncate pl-5 text-[11.5px] text-muted">{thread.lastMessage ?? 'No messages yet'}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-[11px] text-faint">
        {showClient && thread.clientName && <span className="truncate">{thread.clientName}</span>}
        {thread.projectName && <span className="truncate">{thread.projectName}</span>}
        <Badge tone={thread.status === 'open' ? 'success' : 'neutral'}>{thread.status === 'open' ? 'Open' : 'Closed'}</Badge>
        {thread.priority !== 'normal' && <Badge tone={thread.priority === 'high' ? 'danger' : 'neutral'}>{thread.priority}</Badge>}
      </span>
    </button>
  )
}

export function ThreadFiltersBar({ value, onChange }: { value: 'open' | 'closed'; onChange: (value: 'open' | 'closed') => void }) {
  return (
    <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
      {(['open', 'closed'] as const).map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          className={cx(
            'h-7 rounded-tile px-2.5 text-[12.5px] font-medium capitalize transition-colors',
            value === option ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg',
          )}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

export function MessageList({ messages }: { messages: ThreadMessage[] }) {
  if (!messages.length) return <p className="py-8 text-center text-[13px] text-muted">No messages yet. Say hello below.</p>
  return (
    <ul className="flex flex-col gap-3">
      {messages.map((message) => {
        const fromClient = message.authorRole === 'client'
        return (
          <li key={message.id} className={cx('flex items-end gap-2', fromClient ? 'justify-start' : 'justify-end')}>
            {fromClient && <Avatar name={message.authorName ?? 'Client'} hue={165} size={26} />}
            <div className={cx('max-w-[78%]', fromClient ? 'text-left' : 'text-right')}>
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-faint" style={{ justifyContent: fromClient ? 'flex-start' : 'flex-end' }}>
                <span className="font-medium text-muted">{message.authorName ?? (fromClient ? 'Client contact' : 'Delivery team')}</span>
                <span>·</span>
                <span>{relativeTime(message.createdAt)}</span>
              </div>
              <div
                className={cx(
                  'whitespace-pre-wrap rounded-[12px] px-3 py-2 text-left text-[13px] leading-relaxed',
                  fromClient ? 'bg-surface-2 text-fg' : 'bg-fg text-white',
                )}
              >
                {message.body}
              </div>
            </div>
            {!fromClient && <Avatar name={message.authorName ?? 'Team'} hue={215} size={26} />}
          </li>
        )
      })}
    </ul>
  )
}

export function ThreadComposer({
  onSend,
  pending,
  placeholder = 'Write a reply…',
  disabled,
  footer,
}: {
  onSend: (body: string) => Promise<unknown> | void
  pending?: boolean
  placeholder?: string
  disabled?: boolean
  footer?: ReactNode
}) {
  const [body, setBody] = useState('')
  const canSend = body.trim().length > 0 && !pending && !disabled
  async function submit() {
    if (!canSend) return
    const value = body.trim()
    setBody('')
    await onSend(value)
  }
  return (
    <div className="border-t border-line pt-3">
      <Textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder={disabled ? 'This thread is closed.' : placeholder}
        disabled={disabled || pending}
        maxLength={8000}
        className="min-h-[74px]"
      />
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-[11px] text-faint">{footer}</span>
        <Button variant="primary" loading={pending} disabled={!canSend} onClick={() => void submit()}>
          Send
        </Button>
      </div>
    </div>
  )
}
