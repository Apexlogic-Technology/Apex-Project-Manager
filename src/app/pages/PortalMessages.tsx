import { LifeBuoy, MessagesSquare, Plus } from 'lucide-react'
import { useState } from 'react'

import { MessageList, ThreadComposer, ThreadRow, threadKindMeta } from '../components/threads'
import { Badge, Button, Card, Dialog, Drawer, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { api, useApiMutation, usePortal, usePortalThread, usePortalThreads } from '../lib/api'
import { relativeTime } from '../lib/format'
import type { ThreadDetail, ThreadSummary } from '../../shared/types'

// The client side of the same conversations: raise a ticket, chat with the
// delivery team and follow the whole history.
export function PortalMessages() {
  const toast = useToast()
  const [openId, setOpenId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const { data, isLoading } = usePortalThreads()
  const items = data?.items ?? []
  const open = items.filter((thread) => thread.status === 'open')
  const closed = items.filter((thread) => thread.status === 'closed')

  return (
    <div className="mx-auto max-w-[900px] p-5 sm:p-8">
      <PageHeader
        title="Messages & support"
        subtitle="Ask a question, raise a ticket or follow up on your engagements."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New request
          </Button>
        }
      />

      {isLoading && (
        <div className="mt-5 flex flex-col gap-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-card" />
          ))}
        </div>
      )}

      {!isLoading && items.length === 0 && (
        <Card className="mt-5">
          <EmptyState
            icon={<MessagesSquare />}
            title="No conversations yet"
            description="Raise a support ticket or send a message and the delivery team will reply here — and by email once notifications are on."
            action={
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus />
                New request
              </Button>
            }
          />
        </Card>
      )}

      {[
        { label: 'Open', threads: open },
        { label: 'Closed', threads: closed },
      ].map(({ label, threads }) =>
        threads.length ? (
          <div key={label} className="mt-6">
            <h2 className="mb-2 text-[13px] font-semibold text-muted">{label}</h2>
            <Card className="overflow-hidden">
              {threads.map((thread) => (
                <ThreadRow key={thread.id} thread={thread} active={thread.id === openId} onSelect={() => setOpenId(thread.id)} />
              ))}
            </Card>
          </div>
        ) : null,
      )}

      <PortalThreadDrawer id={openId} onClose={() => setOpenId(null)} />
      <NewRequestDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(thread) => {
          setCreating(false)
          setOpenId(thread.id)
          toast('Request sent')
        }}
      />
    </div>
  )
}

function PortalThreadDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const toast = useToast()
  const { data, isLoading } = usePortalThread(id)
  const reply = useApiMutation((input: { id: string; body: string }) => api(`/portal/threads/${input.id}/messages`, { method: 'POST', json: { body: input.body } }), ['portal-threads', 'portal-thread'], {
    onError: (error) => toast(error.message, 'danger'),
  })
  const thread = data?.thread

  return (
    <Drawer open={Boolean(id)} onClose={onClose} title={thread?.subject ?? 'Conversation'} width={680}>
      {isLoading || !thread ? (
        <div className="p-5">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-4 h-40 rounded-card" />
        </div>
      ) : (
        <div className="flex min-h-full flex-col p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={threadKindMeta[thread.kind].tone}>{threadKindMeta[thread.kind].label}</Badge>
            <Badge tone={thread.status === 'open' ? 'success' : 'neutral'} dot>
              {thread.status === 'open' ? 'Open' : 'Closed'}
            </Badge>
            {thread.projectName && <span className="text-[12px] text-faint">{thread.projectName}</span>}
            <span className="ml-auto text-[11.5px] text-faint">opened {relativeTime(thread.createdAt)}</span>
          </div>
          <div className="mt-4 flex-1">
            <MessageList messages={data.messages} />
          </div>
          <div className="mt-4">
            <ThreadComposer
              pending={reply.isPending}
              disabled={thread.status === 'closed'}
              placeholder="Reply to the delivery team…"
              onSend={(body) => reply.mutateAsync({ id: thread.id, body })}
              footer={thread.status === 'closed' ? 'This request is closed.' : 'The team is notified when you reply.'}
            />
          </div>
        </div>
      )}
    </Drawer>
  )
}

function NewRequestDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (thread: ThreadSummary) => void }) {
  const toast = useToast()
  const { data: portal } = usePortal()
  const projects = portal?.projects ?? []
  const [form, setForm] = useState<{ projectId: string; kind: 'chat' | 'ticket'; subject: string; body: string }>({
    projectId: '',
    kind: 'ticket',
    subject: '',
    body: '',
  })
  const create = useApiMutation(
    (input: { projectId: string; kind: 'chat' | 'ticket'; subject: string; body: string }) =>
      api<ThreadDetail>('/portal/threads', {
        method: 'POST',
        json: { projectId: input.projectId || null, kind: input.kind, subject: input.subject, body: input.body },
      }),
    ['portal-threads'],
    {
      onSuccess: (result) => {
        setForm({ projectId: '', kind: 'ticket', subject: '', body: '' })
        onCreated(result.thread)
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New request"
      description="Describe what you need. The delivery team sees it straight away."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={create.isPending}
            disabled={!form.subject.trim() || !form.body.trim()}
            onClick={() => create.mutate(form)}
          >
            Send
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Type">
          <Select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as 'chat' | 'ticket' })}>
            <option value="ticket">Support ticket — needs the team to resolve it</option>
            <option value="chat">Message — a question or update</option>
          </Select>
        </Field>
        {projects.length > 0 && (
          <Field label="Project" hint="Optional">
            <Select value={form.projectId} onChange={(event) => setForm({ ...form, projectId: event.target.value })}>
              <option value="">Not about one project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Subject">
          <Input value={form.subject} maxLength={160} placeholder="Short summary" onChange={(event) => setForm({ ...form, subject: event.target.value })} />
        </Field>
        <Field label="Details">
          <Textarea value={form.body} maxLength={8000} onChange={(event) => setForm({ ...form, body: event.target.value })} />
        </Field>
        <p className="flex items-center gap-1.5 text-[11.5px] text-faint">
          <LifeBuoy className="size-3.5" />
          Tickets stay open until the team closes them; you can reply at any time.
        </p>
      </div>
    </Dialog>
  )
}
