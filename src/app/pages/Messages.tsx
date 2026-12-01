import { CheckCircle2, Inbox, Plus, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { MessageList, ThreadComposer, ThreadFiltersBar, ThreadRow, threadKindMeta } from '../components/threads'
import { Badge, Button, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from '../components/ui'
import { api, useApiMutation, useClients, useProjects, useThread, useThreads } from '../lib/api'
import { cx } from '../lib/cx'
import { relativeTime } from '../lib/format'
import type { ThreadDetail, ThreadSummary } from '../../shared/types'

export function Messages() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('thread')
  const [status, setStatus] = useState<'open' | 'closed'>('open')
  const [creating, setCreating] = useState(false)
  const { data, isLoading } = useThreads({ status })
  const items = data?.items ?? []

  return (
    <div className="mx-auto max-w-[1180px] p-5 sm:p-8">
      <PageHeader
        title="Messages"
        subtitle="Conversations and support tickets from your client contacts, in one place."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New conversation
          </Button>
        }
      />

      <div className="mt-5 grid gap-3 lg:grid-cols-[340px_1fr]">
        <section className="overflow-hidden rounded-card border border-line">
          <ThreadFiltersBar value={status} onChange={setStatus} />
          {isLoading && (
            <div className="flex flex-col gap-2 p-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-16 rounded-control" />
              ))}
            </div>
          )}
          {!isLoading && items.length === 0 && (
            <p className="px-4 py-10 text-center text-[13px] text-muted">
              {status === 'open' ? 'Nothing open. New client messages and tickets land here.' : 'No closed conversations yet.'}
            </p>
          )}
          {items.map((thread) => (
            <ThreadRow
              key={thread.id}
              thread={thread}
              active={thread.id === selected}
              showClient
              onSelect={() => setParams({ thread: thread.id })}
            />
          ))}
        </section>

        <section className="min-h-[420px] rounded-card border border-line p-4">
          {selected ? (
            <Conversation id={selected} />
          ) : (
            <EmptyState icon={<Inbox />} title="Choose a conversation" description="Every client message and support ticket opens here, with the full history and a reply box." />
          )}
        </section>
      </div>

      <NewConversationDialog open={creating} onClose={() => setCreating(false)} onCreated={(thread) => {
        setCreating(false)
        setStatus('open')
        setParams({ thread: thread.id })
      }} />
    </div>
  )
}

function Conversation({ id }: { id: string }) {
  const toast = useToast()
  const { data, isLoading } = useThread(id)
  const reply = useApiMutation((input: { id: string; body: string }) => api(`/threads/${input.id}/messages`, { method: 'POST', json: { body: input.body } }), ['thread', 'threads', 'me'], {
    onError: (error) => toast(error.message, 'danger'),
  })
  const update = useApiMutation(
    (input: { id: string; status: 'open' | 'closed' }) => api(`/threads/${input.id}`, { method: 'PATCH', json: { status: input.status } }),
    ['thread', 'threads', 'me'],
    {
      onSuccess: (_result, input) => toast(input.status === 'closed' ? 'Conversation closed' : 'Conversation reopened'),
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-24 rounded-card" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    )
  }

  const thread = data.thread
  const meta = threadKindMeta[thread.kind]

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-start gap-2 border-b border-line pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[16px] font-semibold">{thread.subject}</h2>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            <Badge tone={thread.status === 'open' ? 'success' : 'neutral'} dot>
              {thread.status === 'open' ? 'Open' : 'Closed'}
            </Badge>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted">
            <span>{thread.clientName ?? 'Client'}</span>
            {thread.projectName && <span>{thread.projectName}</span>}
            <span>opened {relativeTime(thread.createdAt)}</span>
            <span>{data.messages.length} messages</span>
          </p>
        </div>
        <Button
          size="sm"
          loading={update.isPending}
          onClick={() => update.mutate({ id: thread.id, status: thread.status === 'open' ? 'closed' : 'open' })}
        >
          {thread.status === 'open' ? <CheckCircle2 /> : <RotateCcw />}
          {thread.status === 'open' ? 'Close' : 'Reopen'}
        </Button>
      </header>

      <div className="scrollbar-thin flex-1 overflow-y-auto py-4">
        <MessageList messages={data.messages} />
      </div>

      <ThreadComposer
        pending={reply.isPending}
        disabled={thread.status === 'closed'}
        onSend={(body) => reply.mutateAsync({ id: thread.id, body })}
        footer="Replies are emailed to the client contacts when email is configured."
      />
    </div>
  )
}

function NewConversationDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (thread: ThreadSummary) => void }) {
  const toast = useToast()
  const { data: clientData } = useClients()
  const { data: projectData } = useProjects()
  const clients = clientData?.items ?? []
  const [form, setForm] = useState<{ clientId: string; projectId: string; kind: 'chat' | 'ticket'; subject: string; body: string }>({
    clientId: '',
    projectId: '',
    kind: 'chat',
    subject: '',
    body: '',
  })
  const projects = useMemo(
    () => (projectData?.items ?? []).filter((project) => !form.clientId || project.clientId === form.clientId),
    [projectData, form.clientId],
  )
  const create = useApiMutation(
    (input: { clientId: string; projectId: string; kind: 'chat' | 'ticket'; subject: string; body: string }) =>
      api<ThreadDetail>('/threads', {
        method: 'POST',
        json: { clientId: input.clientId, projectId: input.projectId || null, kind: input.kind, subject: input.subject, body: input.body },
      }),
    ['threads', 'me'],
    {
      onSuccess: (result) => {
        setForm({ clientId: '', projectId: '', kind: 'chat', subject: '', body: '' })
        toast('Conversation started')
        onCreated(result.thread)
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Start a conversation"
      description="The client contacts see it in their portal straight away."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={create.isPending}
            disabled={!form.clientId || !form.subject.trim() || !form.body.trim()}
            onClick={() => create.mutate(form)}
          >
            Send
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Client">
          <Select value={form.clientId} onChange={(event) => setForm({ ...form, clientId: event.target.value, projectId: '' })}>
            <option value="">Choose a client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project" hint="Optional">
          <Select value={form.projectId} disabled={!form.clientId} onChange={(event) => setForm({ ...form, projectId: event.target.value })}>
            <option value="">Not about one project</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Type">
          <Select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value as 'chat' | 'ticket' })}>
            <option value="chat">Conversation</option>
            <option value="ticket">Support ticket</option>
          </Select>
        </Field>
        <Field label="Subject">
          <Input value={form.subject} maxLength={160} onChange={(event) => setForm({ ...form, subject: event.target.value })} />
        </Field>
        <Field label="Message">
          <Textarea value={form.body} maxLength={8000} onChange={(event) => setForm({ ...form, body: event.target.value })} />
        </Field>
        <p className={cx('text-[11.5px] text-faint')}>Email goes out when SMTP is configured in Settings → Email.</p>
      </div>
    </Dialog>
  )
}
