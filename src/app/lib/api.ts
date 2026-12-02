import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type {
  ActivityEntry,
  Attachment,
  Client,
  Invoice,
  Meeting,
  Me,
  Member,
  NotificationItem,
  Overview,
  PortalOverview,
  PortalProject,
  Project,
  ProjectDocument,
  Risk,
  SearchResults,
  ServiceAgreement,
  Sprint,
  ThreadDetail,
  ThreadSummary,
  WorkItem,
} from '../../shared/types'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public body?: unknown,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {}
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...rest,
    headers: {
      accept: 'application/json',
      ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(rest.headers ?? {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  if (!response.ok) {
    let message = response.statusText
    let code: string | undefined
    let body: unknown
    try {
      body = await response.json()
      const parsed = body as { error?: string; message?: string }
      message = parsed.message ?? parsed.error ?? message
      code = parsed.error
    } catch {
      /* no body */
    }
    throw new ApiError(response.status, message, code, body)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

// Queries

export const useMe = () =>
  useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false, staleTime: 60_000, refetchInterval: 30_000 })
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview') })

export interface ProjectFilters {
  phase?: string
  status?: string
  q?: string
}

export const useProjects = (filters: ProjectFilters = {}) =>
  useQuery({
    queryKey: ['projects', filters],
    queryFn: () => {
      const params = new URLSearchParams()
      if (filters.phase) params.set('phase', filters.phase)
      if (filters.status) params.set('status', filters.status)
      if (filters.q) params.set('q', filters.q)
      return api<{ items: Project[] }>(`/projects?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export const useProject = (id: string | undefined) =>
  useQuery({
    queryKey: ['project', id],
    queryFn: () =>
      api<{
        project: Project
        sprints: Sprint[]
        documents: ProjectDocument[]
        risks: Risk[]
        meetings: Meeting[]
        attachments: Attachment[]
      }>(`/projects/${id}`),
    enabled: Boolean(id),
  })

export const useClients = (q = '') =>
  useQuery({
    queryKey: ['clients', q],
    queryFn: () => api<{ items: Client[] }>(`/clients?q=${encodeURIComponent(q)}`),
    placeholderData: (previous) => previous,
  })

export const useClient = (id: string | null) =>
  useQuery({
    queryKey: ['client', id],
    queryFn: () => api<{ client: Client; projects: Project[]; documents: ProjectDocument[] }>(`/clients/${id}`),
    enabled: Boolean(id),
  })

export const useItems = (filters: { projectId?: string; sprintId?: string; status?: string } = {}) =>
  useQuery({
    queryKey: ['items', filters],
    queryFn: () => {
      const params = new URLSearchParams()
      if (filters.projectId) params.set('projectId', filters.projectId)
      if (filters.sprintId) params.set('sprintId', filters.sprintId)
      if (filters.status) params.set('status', filters.status)
      return api<{ items: WorkItem[] }>(`/items?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export interface DocumentFilters {
  projectId?: string
  phase?: string
  status?: string
}

export const useDocuments = (filters: DocumentFilters = {}) =>
  useQuery({
    queryKey: ['documents', filters],
    queryFn: () => {
      const params = new URLSearchParams()
      if (filters.projectId) params.set('projectId', filters.projectId)
      if (filters.phase) params.set('phase', filters.phase)
      if (filters.status) params.set('status', filters.status)
      return api<{ items: ProjectDocument[] }>(`/documents?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export const useDocument = (id: string | null) =>
  useQuery({
    queryKey: ['document', id],
    queryFn: () => api<{ document: ProjectDocument; attachments: Attachment[] }>(`/documents/${id}`),
    enabled: Boolean(id),
  })

export const useRisks = (projectId?: string) =>
  useQuery({
    queryKey: ['risks', projectId ?? 'all'],
    queryFn: () => api<{ items: Risk[] }>(`/risks?${projectId ? `projectId=${projectId}` : ''}`),
  })

export const useMeetings = (projectId?: string) =>
  useQuery({
    queryKey: ['meetings', projectId ?? 'all'],
    queryFn: () => api<{ items: Meeting[] }>(`/meetings?${projectId ? `projectId=${projectId}` : ''}`),
    enabled: Boolean(projectId),
  })

export const useMembers = () =>
  useQuery({ queryKey: ['members'], queryFn: () => api<{ items: Member[] }>('/members') })

export const useActivity = (projectId?: string) =>
  useQuery({
    queryKey: ['activity', projectId ?? 'all'],
    queryFn: () => api<{ items: ActivityEntry[] }>(`/activity?limit=120${projectId ? `&projectId=${projectId}` : ''}`),
  })

// Conversations and support tickets. Polling keeps an open thread current
// without a second realtime connection.

export interface ThreadFilters {
  status?: 'open' | 'closed'
  kind?: 'chat' | 'ticket'
  clientId?: string
}

const threadQuery = (filters: ThreadFilters) => {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.kind) params.set('kind', filters.kind)
  if (filters.clientId) params.set('clientId', filters.clientId)
  return params.toString()
}

export const useThreads = (filters: ThreadFilters = {}) =>
  useQuery({
    queryKey: ['threads', filters],
    queryFn: () => api<{ items: ThreadSummary[]; unread: number }>(`/threads?${threadQuery(filters)}`),
    placeholderData: (previous) => previous,
    refetchInterval: 20_000,
  })

export const useThread = (id: string | null) =>
  useQuery({
    queryKey: ['thread', id],
    queryFn: () => api<ThreadDetail>(`/threads/${id}`),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  })

export const usePortalThreads = (enabled = true) =>
  useQuery({
    queryKey: ['portal-threads'],
    queryFn: () => api<{ items: ThreadSummary[] }>('/portal/threads'),
    refetchInterval: 20_000,
    enabled,
  })

export const usePortalThread = (id: string | null) =>
  useQuery({
    queryKey: ['portal-thread', id],
    queryFn: () => api<ThreadDetail>(`/portal/threads/${id}`),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  })

// Client portal. A client account only ever sees its own engagement.

export const usePortal = () =>
  useQuery({ queryKey: ['portal'], queryFn: () => api<PortalOverview>('/portal') })

export const usePortalProject = (id: string | undefined) =>
  useQuery({
    queryKey: ['portal-project', id],
    queryFn: () => api<PortalProject & { attachments: Attachment[] }>(`/portal/projects/${id}`),
    enabled: Boolean(id),
  })

export const usePortalDocument = (id: string | null) =>
  useQuery({
    queryKey: ['portal-document', id],
    queryFn: () => api<{ document: ProjectDocument }>(`/portal/documents/${id}`),
    enabled: Boolean(id),
  })

export const usePortalInvoices = () =>
  useQuery({
    queryKey: ['portal-invoices'],
    queryFn: () => api<{ items: Invoice[]; payments: { configured: boolean; testMode: boolean; publicKey: string } }>('/portal/invoices'),
  })

export const useServices = (kind = '') =>
  useQuery({
    queryKey: ['services', kind],
    queryFn: () => api<{ items: ServiceAgreement[] }>(`/services${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`),
    placeholderData: (previous) => previous,
  })

export const useNotifications = (enabled = true) =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ items: NotificationItem[] }>('/notifications'),
    refetchInterval: 60_000,
    enabled,
  })

export const useSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q],
    queryFn: () => api<SearchResults>(`/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 0,
    staleTime: 10_000,
  })

// Mutations. Each invalidates the lists it can affect; detail pages refetch
// through their own keys.

export function useInvalidate() {
  const client = useQueryClient()
  return (...keys: string[]) => Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })))
}

export function useApiMutation<TInput, TResult>(
  run: (input: TInput) => Promise<TResult>,
  invalidates: string[],
  options?: { onSuccess?: (result: TResult, input: TInput) => void; onError?: (error: Error) => void },
) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, input) => {
      await invalidate(...invalidates)
      options?.onSuccess?.(result, input)
    },
    onError: options?.onError,
  })
}

export async function signOut(): Promise<void> {
  try {
    await api('/auth/logout', { method: 'POST' })
  } finally {
    window.location.assign('/')
  }
}

export async function uploadAttachment(
  file: File,
  target: { projectId?: string; documentId?: string },
): Promise<Attachment> {
  const form = new FormData()
  form.set('file', file)
  if (target.projectId) form.set('projectId', target.projectId)
  if (target.documentId) form.set('documentId', target.documentId)
  const result = await api<{ attachment: Attachment }>('/attachments', { method: 'POST', body: form })
  return result.attachment
}
