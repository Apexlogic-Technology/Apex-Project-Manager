import { createHmac, createSign, randomBytes } from 'node:crypto'
import { Hono } from 'hono'

import { canManageMembers } from '../access'
import { privateJson } from '../auth'
import { id, now } from '../db'
import type { AppContext, Env } from '../env'

const API = 'https://api.github.com'
const API_VERSION = '2022-11-28'
const tokenCache = new Map<string, { token: string; expiresAt: number }>()

type Installation = { id: number; account: { login: string; type: string } }
type Repository = { id: number; full_name: string; default_branch: string }
type Issue = { number: number; title: string; body: string | null; state: 'open' | 'closed'; html_url: string; pull_request?: unknown }
type PullRequest = { number: number; title: string; state: 'open' | 'closed'; html_url: string; head: { sha: string } }

class GitHubApiError extends Error {}

function configured(env: Env): boolean {
  return Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_SLUG && env.GITHUB_APP_PRIVATE_KEY)
}

function stateHash(state: string, secret: string): string {
  return createHmac('sha256', secret).update(state).digest('hex')
}

function appJwt(env: Env): string {
  if (!configured(env)) throw new GitHubApiError('GitHub App is not configured on the server.')
  const issued = Math.floor(Date.now() / 1000) - 60
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ iat: issued, exp: issued + 8 * 60, iss: env.GITHUB_APP_ID })).toString('base64url')
  const input = `${header}.${payload}`
  const signer = createSign('RSA-SHA256')
  signer.update(input)
  signer.end()
  const key = env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, '\n')
  return `${input}.${signer.sign(key, 'base64url')}`
}

async function request(path: string, token: string, init?: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': API_VERSION,
        'User-Agent': 'Delivery-Studio',
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new GitHubApiError('Could not reach GitHub.')
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    console.error('GitHub API response', response.status, detail.slice(0, 300))
    throw new GitHubApiError(`GitHub returned HTTP ${response.status}. Check the App permissions and connection.`)
  }
  return response
}

async function json<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  return (await request(path, token, init)).json() as Promise<T>
}

async function installationToken(env: Env, installationId: string): Promise<string> {
  const cached = tokenCache.get(installationId)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token
  const result = await json<{ token: string; expires_at: string }>(
    `/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    appJwt(env),
    { method: 'POST' },
  )
  const expiresAt = new Date(result.expires_at).getTime()
  if (!result.token || !Number.isFinite(expiresAt)) throw new GitHubApiError('GitHub returned an invalid installation token.')
  tokenCache.set(installationId, { token: result.token, expiresAt })
  return result.token
}

async function installationFor(c: Parameters<typeof privateJson>[0]) {
  const row = await c
    .get('db')
    .prepare(`SELECT installation_id, account_login, account_type FROM github_installations WHERE owner_sub = ?`)
    .bind(c.get('access').ownerSub)
    .first<{ installation_id: string | number; account_login: string; account_type: string }>()
  if (!row) return null
  return { ...row, installation_id: String(row.installation_id) }
}

async function repositories(env: Env, installationId: string): Promise<Repository[]> {
  const token = await installationToken(env, installationId)
  const found: Repository[] = []
  let path: string | null = '/installation/repositories?per_page=100'
  while (path && found.length < 1000) {
    const response = await request(path, token)
    const body = await response.json() as { repositories?: Repository[] }
    found.push(...(body.repositories ?? []))
    const next = response.headers.get('link')?.split(',').find((part) => part.includes('rel="next"'))
    const match = next?.match(/<([^>]+)>/)
    if (!match) {
      path = null
    } else {
      const url = new URL(match[1])
      if (url.hostname !== 'api.github.com') throw new GitHubApiError('GitHub returned an invalid pagination link.')
      path = `${url.pathname}${url.search}`
    }
  }
  return found
}

function repoPath(fullName: string): string {
  const [owner, repo, extra] = fullName.split('/')
  if (!owner || !repo || extra || owner === '.' || owner === '..' || repo === '.' || repo === '..' || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Invalid linked repository name.')
  }
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
}

async function getProjectRepository(c: Parameters<typeof privateJson>[0], projectId: string) {
  return c
    .get('db')
    .prepare(`SELECT repository_id, full_name, default_branch FROM github_repositories WHERE owner_sub = ? AND project_id = ?`)
    .bind(c.get('access').ownerSub, projectId)
    .first<{ repository_id: string | number; full_name: string; default_branch: string }>()
}

async function withGitHub(c: Parameters<typeof privateJson>[0], handler: () => Promise<Response>) {
  try {
    return await handler()
  } catch (error) {
    if (!(error instanceof GitHubApiError)) throw error
    console.error('GitHub integration error', error.message)
    return c.json({ error: error.message }, 502)
  }
}

export const github = new Hono<AppContext>()

github.get('/status', async (c) => {
  const installation = await installationFor(c)
  return privateJson(c, {
    configured: configured(c.env),
    connected: Boolean(installation),
    account: installation ? { login: installation.account_login, type: installation.account_type } : null,
  })
})

github.post('/install', async (c) => {
  if (!canManageMembers(c.get('access'))) return c.json({ error: 'Only an owner or admin can connect GitHub.' }, 403)
  if (!configured(c.env)) return c.json({ error: 'Configure GITHUB_APP_ID, GITHUB_APP_SLUG, and GITHUB_APP_PRIVATE_KEY on the server first.' }, 503)
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const state = randomBytes(32).toString('base64url')
  const timestamp = now()
  await db.prepare(`DELETE FROM github_install_states WHERE expires_at <= ?`).bind(timestamp).run()
  await db
    .prepare(`INSERT INTO github_install_states (token_hash, owner_sub, account_sub, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(stateHash(state, c.env.SESSION_SECRET), ownerSub, c.get('identity').sub, timestamp + 10 * 60 * 1000, timestamp)
    .run()
  return privateJson(c, { url: `https://github.com/apps/${encodeURIComponent(c.env.GITHUB_APP_SLUG!)}/installations/new?state=${encodeURIComponent(state)}` })
})

github.get('/callback', async (c) => {
  const access = c.get('access')
  if (!canManageMembers(access)) return c.json({ error: 'Only an owner or admin can connect GitHub.' }, 403)
  const installationId = c.req.query('installation_id') ?? ''
  const state = c.req.query('state') ?? ''
  if (!/^\d{1,20}$/.test(installationId) || !/^[A-Za-z0-9_-]{32,100}$/.test(state)) {
    return c.json({ error: 'GitHub installation callback is invalid.' }, 400)
  }
  const db = c.get('db')
  const savedState = await db
    .prepare(`SELECT token_hash FROM github_install_states WHERE token_hash = ? AND owner_sub = ? AND account_sub = ? AND expires_at > ?`)
    .bind(stateHash(state, c.env.SESSION_SECRET), access.ownerSub, c.get('identity').sub, now())
    .first()
  if (!savedState) return c.json({ error: 'GitHub installation request expired. Start the connection again.' }, 400)
  return withGitHub(c, async () => {
    const appInstallation = await json<Installation>(`/app/installations/${encodeURIComponent(installationId)}`, appJwt(c.env))
    await installationToken(c.env, installationId)
    await db.batch([
      db.prepare(
        `INSERT INTO github_installations (owner_sub, installation_id, account_login, account_type, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_sub) DO UPDATE SET installation_id = EXCLUDED.installation_id, account_login = EXCLUDED.account_login,
         account_type = EXCLUDED.account_type, updated_at = EXCLUDED.updated_at`,
      ).bind(access.ownerSub, installationId, appInstallation.account.login, appInstallation.account.type, now(), now()),
      db.prepare(`DELETE FROM github_install_states WHERE token_hash = ?`).bind(stateHash(state, c.env.SESSION_SECRET)),
    ])
    return c.redirect('/settings?github=connected', 302)
  })
})

github.delete('/installation', async (c) => {
  if (!canManageMembers(c.get('access'))) return c.json({ error: 'Only an owner or admin can disconnect GitHub.' }, 403)
  await c.get('db').prepare(`DELETE FROM github_installations WHERE owner_sub = ?`).bind(c.get('access').ownerSub).run()
  return privateJson(c, { ok: true })
})

github.get('/repositories', async (c) => {
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  return withGitHub(c, async () => privateJson(c, { items: await repositories(c.env, installation.installation_id) }))
})

github.get('/projects/:projectId/repository', async (c) => {
  const project = await c.get('db').prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(c.get('access').ownerSub, c.req.param('projectId')).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  return privateJson(c, { repository: await getProjectRepository(c, c.req.param('projectId')) })
})

github.put('/projects/:projectId/repository', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.param('projectId')
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(ownerSub, projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const input = await c.req.json<{ repositoryId?: unknown }>()
  const repositoryId = typeof input.repositoryId === 'number' ? String(input.repositoryId) : String(input.repositoryId ?? '')
  if (!/^\d{1,20}$/.test(repositoryId)) return c.json({ error: 'Choose a valid GitHub repository.' }, 400)
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  return withGitHub(c, async () => {
    const available = await repositories(c.env, installation.installation_id)
    const repository = available.find((item) => String(item.id) === repositoryId)
    if (!repository) return c.json({ error: 'Repository is not accessible to this GitHub App installation.' }, 403)
    await db
      .prepare(
        `INSERT INTO github_repositories (owner_sub, project_id, repository_id, full_name, default_branch, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_sub, project_id) DO UPDATE SET repository_id = EXCLUDED.repository_id, full_name = EXCLUDED.full_name,
         default_branch = EXCLUDED.default_branch, updated_at = EXCLUDED.updated_at`,
      )
      .bind(ownerSub, projectId, repository.id, repository.full_name, repository.default_branch || 'main', now(), now())
      .run()
    return privateJson(c, { repository })
  })
})

github.delete('/projects/:projectId/repository', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.param('projectId')
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(ownerSub, projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  await db.batch([
    db.prepare(`DELETE FROM github_issue_links WHERE owner_sub = ? AND project_id = ?`).bind(ownerSub, projectId),
    db.prepare(`DELETE FROM github_repositories WHERE owner_sub = ? AND project_id = ?`).bind(ownerSub, projectId),
  ])
  return privateJson(c, { ok: true })
})

github.get('/projects/:projectId/issues', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.param('projectId')
  const repository = await getProjectRepository(c, projectId)
  if (!repository) return c.json({ error: 'Link a GitHub repository to this project first.' }, 409)
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  return withGitHub(c, async () => {
    const token = await installationToken(c.env, installation.installation_id)
    const response = await json<Issue[]>(`${repoPath(repository.full_name)}/issues?state=all&per_page=100&sort=updated&direction=desc`, token)
    const links = await db.prepare(`SELECT issue_number FROM github_issue_links WHERE owner_sub = ? AND project_id = ?`).bind(ownerSub, projectId).all<{ issue_number: string | number }>()
    const imported = new Set(links.results.map((row) => String(row.issue_number)))
    return privateJson(c, { items: response.filter((issue) => !issue.pull_request).map((issue) => ({ ...issue, imported: imported.has(String(issue.number)) })) })
  })
})

github.post('/projects/:projectId/issues/import', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.param('projectId')
  const project = await db.prepare(`SELECT id FROM projects WHERE owner_sub = ? AND id = ?`).bind(ownerSub, projectId).first()
  if (!project) return c.json({ error: 'Project not found.' }, 404)
  const repository = await getProjectRepository(c, projectId)
  if (!repository) return c.json({ error: 'Link a GitHub repository to this project first.' }, 409)
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  const input = await c.req.json<{ issueNumbers?: unknown }>()
  const issueNumbers = Array.isArray(input.issueNumbers)
    ? [...new Set(input.issueNumbers.filter((value): value is number => Number.isInteger(value) && Number(value) > 0))]
    : []
  if (!issueNumbers.length || issueNumbers.length > 50) return c.json({ error: 'Select between 1 and 50 issues to import.' }, 400)
  return withGitHub(c, async () => {
    const token = await installationToken(c.env, installation.installation_id)
    const rows = await Promise.all(issueNumbers.map((number) => json<Issue>(`${repoPath(repository.full_name)}/issues/${number}`, token)))
    const uniqueIssues = rows.filter((issue) => !issue.pull_request)
    if (uniqueIssues.length !== issueNumbers.length) return c.json({ error: 'Pull requests cannot be imported as issues.' }, 400)
    const existing = await db
      .prepare(`SELECT issue_number FROM github_issue_links WHERE owner_sub = ? AND repository_id = ? AND issue_number IN (${issueNumbers.map(() => '?').join(', ')})`)
      .bind(ownerSub, repository.repository_id, ...issueNumbers)
      .all<{ issue_number: string | number }>()
    const already = new Set(existing.results.map((row) => String(row.issue_number)))
    const newIssues = uniqueIssues.filter((issue) => !already.has(String(issue.number)))
    if (!newIssues.length) return privateJson(c, { imported: 0 })
    const positionRow = await db.prepare(`SELECT COALESCE(MAX(position), 0) AS position FROM items WHERE owner_sub = ? AND project_id = ?`).bind(ownerSub, projectId).first<{ position: number }>()
    const timestamp = now()
    const statements = newIssues.flatMap((issue, index) => {
      const itemId = id()
      return [
        db.prepare(
          `INSERT INTO items (id, owner_sub, project_id, sprint_id, type, title, description, acceptance, priority, points, status, assignee, position, created_at, updated_at)
           VALUES (?, ?, ?, NULL, 'story', ?, ?, NULL, 'should', 0, ?, NULL, ?, ?, ?)`,
        ).bind(itemId, ownerSub, projectId, issue.title.slice(0, 200), issue.body?.slice(0, 5000) ?? null, issue.state === 'closed' ? 'done' : 'backlog', Number(positionRow?.position ?? 0) + index + 1, timestamp, timestamp),
        db.prepare(
          `INSERT INTO github_issue_links (owner_sub, project_id, item_id, repository_id, issue_number, issue_url, github_state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(ownerSub, projectId, itemId, repository.repository_id, issue.number, issue.html_url, issue.state, timestamp, timestamp),
      ]
    })
    await db.batch(statements)
    return privateJson(c, { imported: newIssues.length })
  })
})

github.post('/projects/:projectId/issues/:issueNumber/sync', async (c) => {
  const db = c.get('db')
  const ownerSub = c.get('access').ownerSub
  const projectId = c.req.param('projectId')
  const issueNumber = c.req.param('issueNumber')
  if (!/^\d{1,20}$/.test(issueNumber)) return c.json({ error: 'Invalid issue number.' }, 400)
  const repository = await getProjectRepository(c, projectId)
  if (!repository) return c.json({ error: 'Link a GitHub repository to this project first.' }, 409)
  const link = await db
    .prepare(`SELECT item_id FROM github_issue_links WHERE owner_sub = ? AND project_id = ? AND issue_number = ? AND repository_id = ?`)
    .bind(ownerSub, projectId, issueNumber, repository.repository_id)
    .first<{ item_id: string }>()
  if (!link) return c.json({ error: 'This GitHub issue is not imported into the project.' }, 404)
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  return withGitHub(c, async () => {
    const token = await installationToken(c.env, installation.installation_id)
    const issue = await json<Issue>(`${repoPath(repository.full_name)}/issues/${issueNumber}`, token)
    if (issue.pull_request) return c.json({ error: 'The linked GitHub record is a pull request, not an issue.' }, 400)
    const current = await db.prepare(`SELECT status FROM items WHERE owner_sub = ? AND project_id = ? AND id = ?`).bind(ownerSub, projectId, link.item_id).first<{ status: string }>()
    if (!current) return c.json({ error: 'The linked backlog item no longer exists.' }, 404)
    const nextStatus = issue.state === 'closed' ? 'done' : current.status === 'done' ? 'backlog' : current.status
    await db.batch([
      db.prepare(`UPDATE items SET status = ?, updated_at = ? WHERE owner_sub = ? AND project_id = ? AND id = ?`).bind(nextStatus, now(), ownerSub, projectId, link.item_id),
      db.prepare(`UPDATE github_issue_links SET github_state = ?, updated_at = ? WHERE owner_sub = ? AND project_id = ? AND issue_number = ? AND repository_id = ?`)
        .bind(issue.state, now(), ownerSub, projectId, issueNumber, repository.repository_id),
    ])
    return privateJson(c, { issueNumber: issue.number, issueState: issue.state, itemStatus: nextStatus })
  })
})

github.get('/projects/:projectId/pulls', async (c) => {
  const projectId = c.req.param('projectId')
  const repository = await getProjectRepository(c, projectId)
  if (!repository) return c.json({ error: 'Link a GitHub repository to this project first.' }, 409)
  const installation = await installationFor(c)
  if (!installation) return c.json({ error: 'Connect a GitHub App installation first.' }, 409)
  return withGitHub(c, async () => {
    const token = await installationToken(c.env, installation.installation_id)
    const pulls = await json<PullRequest[]>(`${repoPath(repository.full_name)}/pulls?state=open&per_page=20&sort=updated&direction=desc`, token)
    const items = await Promise.all(pulls.map(async (pull) => {
      const checks = await json<{ total_count: number; check_runs: { name: string; status: string; conclusion: string | null; html_url: string }[] }>(
        `${repoPath(repository.full_name)}/commits/${encodeURIComponent(pull.head.sha)}/check-runs?per_page=100`,
        token,
      )
      return {
        number: pull.number,
        title: pull.title,
        state: pull.state,
        url: pull.html_url,
        checks: checks.check_runs.slice(0, 20),
        checkCount: checks.total_count,
      }
    }))
    return privateJson(c, { items })
  })
})
