import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, GitPullRequest, RefreshCw } from 'lucide-react'

import { api } from '../lib/api'
import { Badge, Button, Card, Select, useToast } from './ui'

type Repository = { id: number; full_name: string; default_branch: string }
type Issue = { number: number; title: string; state: 'open' | 'closed'; html_url: string; imported: boolean }
type Pull = {
  number: number
  title: string
  state: string
  url: string
  checks: { name: string; status: string; conclusion: string | null; html_url: string }[]
  checkCount: number
}

export function GitHubProject({ projectId }: { projectId: string }) {
  const toast = useToast()
  const [connected, setConnected] = useState(false)
  const [repository, setRepository] = useState<Repository | null>(null)
  const [repositories, setRepositories] = useState<Repository[]>([])
  const [selectedRepository, setSelectedRepository] = useState('')
  const [issues, setIssues] = useState<Issue[]>([])
  const [pulls, setPulls] = useState<Pull[]>([])
  const [selectedIssues, setSelectedIssues] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [status, linked] = await Promise.all([
        api<{ connected: boolean }>('/github/status'),
        api<{ repository: { repository_id: string | number; full_name: string; default_branch: string } | null }>(`/github/projects/${projectId}/repository`),
      ])
      setConnected(status.connected)
      const row = linked.repository
      setRepository(row ? { id: Number(row.repository_id), full_name: row.full_name, default_branch: row.default_branch } : null)
      if (status.connected) {
        const [repos, issueResult, pullResult] = await Promise.all([
          api<{ items: Repository[] }>('/github/repositories'),
          row ? api<{ items: Issue[] }>(`/github/projects/${projectId}/issues`) : Promise.resolve({ items: [] }),
          row ? api<{ items: Pull[] }>(`/github/projects/${projectId}/pulls`) : Promise.resolve({ items: [] }),
        ])
        setRepositories(repos.items)
        setIssues(issueResult.items)
        setPulls(pullResult.items)
      } else {
        setRepositories([])
        setIssues([])
        setPulls([])
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load GitHub project data.')
    }
  }, [projectId])

  useEffect(() => { void load() }, [load])

  async function linkRepository() {
    setBusy(true)
    setError('')
    try {
      await api(`/github/projects/${projectId}/repository`, { method: 'PUT', json: { repositoryId: Number(selectedRepository) } })
      setSelectedRepository('')
      await load()
      toast('Repository linked')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not link repository.')
    } finally {
      setBusy(false)
    }
  }

  async function importIssues() {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ imported: number }>(`/github/projects/${projectId}/issues/import`, { method: 'POST', json: { issueNumbers: selectedIssues } })
      setSelectedIssues([])
      await load()
      toast(`${result.imported} issue${result.imported === 1 ? '' : 's'} imported`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not import issues.')
    } finally {
      setBusy(false)
    }
  }

  async function syncIssue(issueNumber: number) {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ issueState: string; itemStatus: string }>(`/github/projects/${projectId}/issues/${issueNumber}/sync`, { method: 'POST' })
      await load()
      toast(`GitHub ${result.issueState} → backlog ${result.itemStatus}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not refresh issue state.')
    } finally {
      setBusy(false)
    }
  }

  if (!connected) {
    return (
      <Card className="mt-4 p-5">
        <h2 className="text-[14px] font-semibold">GitHub is not connected</h2>
        <p className="mt-1 text-[13px] text-muted">An owner or admin can connect the GitHub App in Settings.</p>
        {error && <p role="alert" className="mt-3 text-[12.5px] text-danger">{error}</p>}
      </Card>
    )
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      {error && <p role="alert" className="rounded-card border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</p>}
      {!repository ? (
        <Card className="p-5">
          <h2 className="text-[14px] font-semibold">Link a repository</h2>
          <p className="mt-1 text-[13px] text-muted">The link is scoped to this project. Repository access is limited to the GitHub App installation.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Select value={selectedRepository} onChange={(event) => setSelectedRepository(event.target.value)} className="min-w-[220px] flex-1">
              <option value="">Choose a repository</option>
              {repositories.map((repo) => <option key={repo.id} value={repo.id}>{repo.full_name}</option>)}
            </Select>
            <Button variant="primary" loading={busy} disabled={!selectedRepository} onClick={linkRepository}>Link repository</Button>
          </div>
          {repositories.length === 0 && <p className="mt-3 text-[12px] text-faint">No repositories are available. Confirm that the GitHub App has repository access.</p>}
        </Card>
      ) : (
        <>
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <GitPullRequest className="size-4 text-muted" />
              <h2 className="text-[14px] font-semibold">{repository.full_name}</h2>
              <span className="text-[12px] text-faint">default branch: {repository.default_branch}</span>
              <Button size="sm" className="ml-auto" onClick={() => void load()}><RefreshCw />Refresh</Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
              <h2 className="flex-1 text-[14px] font-semibold">GitHub issues</h2>
              <span className="text-[12px] text-muted">{issues.length} recent</span>
              <Button size="sm" variant="primary" loading={busy} disabled={!selectedIssues.length} onClick={importIssues}>Import selected</Button>
            </div>
            <ul className="divide-y divide-line">
              {issues.map((issue) => (
                <li key={issue.number} className="flex items-center gap-3 px-4 py-3">
                  {issue.imported ? (
                    <Button size="sm" variant="ghost" loading={busy} onClick={() => syncIssue(issue.number)}>Sync state</Button>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`Select issue ${issue.number}`}
                      checked={selectedIssues.includes(issue.number)}
                      onChange={(event) => setSelectedIssues((current) => event.target.checked ? [...current, issue.number] : current.filter((value) => value !== issue.number))}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <a href={issue.html_url} target="_blank" rel="noreferrer" className="block truncate text-[13px] font-medium hover:underline">
                      #{issue.number} {issue.title} <ExternalLink className="inline size-3" />
                    </a>
                  </span>
                  <Badge tone={issue.state === 'closed' ? 'success' : 'neutral'}>{issue.state}</Badge>
                  {issue.imported && <Badge tone="info">Imported</Badge>}
                </li>
              ))}
              {issues.length === 0 && <li className="p-8 text-center text-[13px] text-muted">No issues found.</li>}
            </ul>
            <p className="border-t border-line px-4 py-2.5 text-[11.5px] text-faint">Manual sync only pulls the issue open/closed state into the backlog. No comments are sent to GitHub.</p>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-line p-4">
              <h2 className="text-[14px] font-semibold">Open pull requests and checks</h2>
            </div>
            <ul className="divide-y divide-line">
              {pulls.map((pull) => (
                <li key={pull.number} className="px-4 py-3">
                  <a href={pull.url} target="_blank" rel="noreferrer" className="text-[13px] font-medium hover:underline">#{pull.number} {pull.title} <ExternalLink className="inline size-3" /></a>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {pull.checks.length ? pull.checks.map((check, index) => (
                      <Badge key={`${check.name}-${index}`} tone={check.conclusion === 'success' ? 'success' : check.conclusion === 'failure' ? 'danger' : 'neutral'}>
                        {check.name}: {check.conclusion ?? check.status}
                      </Badge>
                    )) : <span className="text-[12px] text-faint">{pull.checkCount ? `${pull.checkCount} checks` : 'No checks reported'}</span>}
                  </div>
                </li>
              ))}
              {pulls.length === 0 && <li className="p-8 text-center text-[13px] text-muted">No open pull requests.</li>}
            </ul>
          </Card>
        </>
      )}
    </div>
  )
}
