import { Archive, Building2, Download, PlugZap, Plus, Trash2, UserRound, Users } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

import { AiProviderSettings } from '../components/ai-provider-settings'
import { BrandingSection, ClientOnboarding, EmailSection, GateDocumentsSection, PaymentsSection } from '../components/settings-sections'
import { Avatar, Badge, Button, ConfirmDialog, Dialog, Field, Input, PageHeader, Select, useToast } from '../components/ui'
import { api, useApiMutation, useClients, useMe, useMembers } from '../lib/api'
import { MEMBER_ROLES, type Member, type MemberRole } from '../../shared/types'

type SettingsSection = 'account' | 'workspace' | 'integrations' | 'data'

const SETTINGS_SECTIONS = [
  {
    key: 'account',
    group: 'PERSONAL',
    label: 'Account',
    shortLabel: 'Account',
    detail: 'Profile & sign-in',
    description: 'Manage your profile, password and access to this account.',
    icon: UserRound,
  },
  {
    key: 'workspace',
    group: 'WORKSPACE',
    label: 'Workspace',
    shortLabel: 'Workspace',
    detail: 'Team, brand & access',
    description: 'Shape your workspace identity, team access and delivery rules.',
    icon: Building2,
  },
  {
    key: 'integrations',
    group: 'WORKSPACE',
    label: 'Integrations',
    shortLabel: 'Connect',
    detail: 'AI & connected tools',
    description: 'Connect AI, email, payments and developer tools to your workflow.',
    icon: PlugZap,
  },
  {
    key: 'data',
    group: 'ADMINISTRATION',
    label: 'Data & exports',
    shortLabel: 'Data',
    detail: 'Backups & portability',
    description: 'Control backups, export workspace records and manage portfolio data.',
    icon: Archive,
  },
] as const

export function Settings() {
  const { data: me } = useMe()
  const toast = useToast()
  const [section, setSection] = useState<SettingsSection>('integrations')
  const [confirm, setConfirm] = useState<'reset' | 'clear' | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  const invalidate = ['me', 'overview', 'projects', 'project', 'clients', 'client', 'items', 'documents', 'document', 'risks', 'meetings']

  const reset = useApiMutation(() => api('/workspace/reset', { method: 'POST' }), invalidate, {
    onSuccess: () => {
      setConfirm(null)
      toast('Sample engagements restored')
    },
  })
  const clear = useApiMutation(() => api('/workspace/data', { method: 'DELETE' }), invalidate, {
    onSuccess: () => {
      setConfirm(null)
      toast('Portfolio cleared')
    },
  })

  if (!me) return null

  const canManage = me.membership.role === 'owner' || me.membership.role === 'admin'
  const activeSection = SETTINGS_SECTIONS.find((item) => item.key === section) ?? SETTINGS_SECTIONS[0]

  return (
    <div className="mx-auto max-w-[1240px] p-5 sm:p-8">
      <PageHeader title="Settings" subtitle={`Manage ${me.workspace.name}, your account and connected tools.`} />

      <div className="mt-7 grid items-start gap-4 lg:grid-cols-[210px,minmax(0,1fr)] lg:gap-7">
        <nav aria-label="Settings sections" className="grid grid-cols-4 gap-1 rounded-[16px] border border-line bg-surface p-1.5 shadow-card lg:sticky lg:top-5 lg:flex lg:flex-col lg:gap-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          <p className="hidden px-3 pb-2 pt-1 text-[10px] font-semibold tracking-[0.16em] text-faint lg:block">SETTINGS MENU</p>
          {SETTINGS_SECTIONS.map(({ key, group, label, shortLabel, detail, icon: Icon }, index) => (
            <div key={key} className="min-w-0">
              {(index === 0 || SETTINGS_SECTIONS[index - 1].group !== group) && (
                <p className="hidden px-3 pb-1 pt-3 text-[9px] font-semibold tracking-[0.16em] text-faint lg:block">{group}</p>
              )}
              <button
                type="button"
                aria-current={section === key ? 'page' : undefined}
                aria-controls="settings-panel"
                onClick={() => setSection(key)}
                className={`relative flex min-w-0 flex-col items-center gap-1.5 rounded-[11px] px-1.5 py-2 text-center transition-[background-color,color,box-shadow] lg:w-full lg:flex-row lg:items-start lg:gap-3 lg:px-3 lg:py-3 lg:text-left ${
                  section === key
                    ? 'bg-accent-soft text-fg shadow-[inset_0_0_0_1px_rgb(0_0_0/0.04)] lg:bg-surface lg:shadow-card'
                    : 'text-muted hover:bg-surface-2 lg:hover:bg-surface'
                }`}
              >
                <span className={`grid size-8 shrink-0 place-items-center rounded-[9px] lg:size-9 ${section === key ? 'bg-surface text-accent' : 'bg-surface-2 text-muted'}`}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 lg:pt-0.5">
                  <span className="hidden truncate text-[13px] font-semibold lg:block">{label}</span>
                  <span className="block truncate text-[10.5px] font-medium lg:hidden">{shortLabel}</span>
                  <span className="hidden truncate text-[11.5px] text-faint lg:block">{detail}</span>
                </span>
              </button>
            </div>
          ))}
        </nav>

        <main className="min-w-0 overflow-hidden rounded-[18px] border border-line bg-surface shadow-card">
          <header className="flex items-start gap-3 border-b border-line bg-gradient-to-r from-surface to-bg/60 px-4 py-4 sm:px-6 sm:py-5">
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent">
              <activeSection.icon className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[9.5px] font-semibold tracking-[0.16em] text-faint">{activeSection.group}</p>
              <h2 id="settings-panel-title" className="mt-0.5 text-[18px] font-semibold tracking-[-0.025em]">{activeSection.label}</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{activeSection.description}</p>
            </div>
          </header>
          <div className="p-4 sm:p-6">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={section}
                id="settings-panel"
                role="region"
                aria-labelledby="settings-panel-title"
                initial={{ opacity: 0, y: 7 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="space-y-6"
              >
      {section === 'account' && <>
      <section>
        <div className="mt-3 flex items-center gap-4 rounded-card border border-line p-4">
          <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={210} src={me.user.picture} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-medium">{me.user.name ?? 'Signed in'}</p>
            {me.user.email && <p className="truncate text-[13px] text-muted">{me.user.email}</p>}
          </div>
          <Button
            type="button"
            onClick={async () => {
              await api('/auth/logout', { method: 'POST' })
              window.location.assign('/')
            }}
          >
            Sign out
          </Button>
        </div>
        <form
          className="mt-3 grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2"
          onSubmit={async (event) => {
            event.preventDefault()
            try {
              await api('/auth/change-password', { method: 'POST', json: { currentPassword, newPassword } })
              setCurrentPassword('')
              setNewPassword('')
              toast('Password updated')
            } catch (error) {
              toast(error instanceof Error ? error.message : 'Password update failed', 'danger')
            }
          }}
        >
          <Field label="Current password">
            <Input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </Field>
          <Field label="New password" hint="At least 12 characters">
            <Input type="password" autoComplete="new-password" minLength={12} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Button variant="primary" type="submit" disabled={!currentPassword || newPassword.length < 12}>Change password</Button>
          </div>
        </form>
      </section>
      </>}

      {section === 'workspace' && <>
      <section>
        <BrandingSection canManage={canManage} />
      </section>

      <section>
        <GateDocumentsSection currentRole={me.membership.role} />
      </section>

      <section>
        <TeamSection currentRole={me.membership.role} />
        <ClientOnboarding />
      </section>

      <section>
        <h2 className="text-[14px] font-semibold">How the workspace is organised</h2>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line text-[13px]">
          {[
            ['Clients', 'Who you deliver for. Projects, documents and risks roll up to a client.'],
            ['Projects', 'One engagement: phase, commercial model, budget, product owner and delivery lead.'],
            ['Delivery board', 'Every backlog item across projects, moving through Ready, In progress, Review and Done.'],
            ['Documents', 'The lightweight paperwork each phase asks for. An admin chooses which documents gate a phase.'],
            ['Risks & issues', 'One register for the portfolio with likelihood, impact and mitigation.'],
          ].map(([label, detail]) => (
            <li key={label} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:gap-4">
              <span className="w-[130px] shrink-0 font-medium">{label}</span>
              <span className="text-muted">{detail}</span>
            </li>
          ))}
        </ul>
      </section>
      </>}

      {section === 'integrations' && <>
      <section>
        {canManage ? (
          <AiProviderSettings canManage />
        ) : (
          <div className="rounded-card border border-line bg-bg/50 p-4">
            <h3 className="text-[14px] font-semibold">AI provider</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              AI is {me.capabilities.ai ? 'configured' : 'not configured'} for this workspace. Only an owner or admin can view or change provider credentials.
            </p>
          </div>
        )}
      </section>

      <section>
        <h2 className="text-[14px] font-semibold">Connections</h2>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line">
          {[
            ['Database', me.capabilities.database, 'PostgreSQL via DATABASE_URL'],
            ['File storage', me.capabilities.files, 'Self-hosted ATTACHMENTS_DIR'],
            ['Password accounts', me.capabilities.auth === 'password', 'Provisioned server-side sessions'],
            ['Email notifications', me.capabilities.email, 'Email settings below, or SMTP_HOST and SMTP_FROM'],
            ['AI features', me.capabilities.ai, 'Pasted text, PDF extraction and document drafting'],
          ].map(([label, ok, detail]) => (
            <li key={label as string} className="flex h-13 items-center gap-3 px-4">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{label}</span>
                <span className="block truncate text-[12px] text-faint">{detail}</span>
              </span>
              <Badge tone={ok ? 'success' : 'neutral'} dot>
                {ok ? 'Connected' : 'Not connected'}
              </Badge>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <EmailSection currentRole={me.membership.role} />
      </section>

      <section>
        <PaymentsSection currentRole={me.membership.role} />
      </section>

      <section>
        <GitHubSection currentRole={me.membership.role} />
      </section>
      </>}

      {section === 'data' && <>
      <section>
        <BackupSettings currentRole={me.membership.role} />
      </section>

      <section>
        <h2 className="text-[14px] font-semibold">Export</h2>
        <p className="mt-1 text-[12.5px] text-muted">Download everything as a structured bundle, or take the registers as CSV for a spreadsheet or an auditor.</p>
        <ul className="mt-3 divide-y divide-line rounded-card border border-line">
          {[
            ['/api/export/workspace', 'Workspace bundle', 'Clients, projects, sprints, backlog, documents, risks, ceremonies, attachments and members as JSON.'],
            ['/api/export/projects.csv', 'Projects CSV', 'One row per engagement with phase, status, health and budget.'],
            ['/api/export/items.csv', 'Backlog CSV', 'Every story, task, bug and spike with its sprint and assignee.'],
            ['/api/export/documents.csv', 'Documents CSV', 'The document register with phase, status and sign-off date.'],
            ['/api/export/risks.csv', 'Risks CSV', 'The portfolio risk and issue register with mitigation.'],
            ['/api/export/clients.csv', 'Clients CSV', 'Your client list with contacts.'],
          ].map(([href, label, detail]) => (
            <li key={href as string} className="flex items-center gap-3 p-4">
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{label}</span>
                <span className="block text-[12.5px] text-muted">{detail}</span>
              </span>
              <a href={href as string} download className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line-strong px-2.5 text-[12.5px] font-medium text-muted transition-colors hover:text-fg">
                <Download className="size-3.5" />
                Download
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="text-[14px] font-semibold">Data</h2>
        <div className="mt-3 divide-y divide-line rounded-card border border-line">
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Restore sample engagements</span>
              <span className="block text-[12.5px] text-muted">Replaces everything with the starter portfolio: clients, projects, sprints, documents and risks.</span>
            </span>
            <Button onClick={() => setConfirm('reset')}>Restore</Button>
          </div>
          <div className="flex items-center gap-3 p-4">
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">Clear portfolio</span>
              <span className="block text-[12.5px] text-muted">Deletes every project, document, risk and attachment. This cannot be undone.</span>
            </span>
            <Button variant="danger" onClick={() => setConfirm('clear')}>
              Clear
            </Button>
          </div>
        </div>
      </section>
      </>}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <ConfirmDialog
        open={confirm === 'reset'}
        onClose={() => setConfirm(null)}
        onConfirm={() => reset.mutate(undefined)}
        loading={reset.isPending}
        title="Restore sample engagements?"
        description="Everything in the workspace is replaced with the starter portfolio."
        confirmLabel="Restore"
      />
      <ConfirmDialog
        open={confirm === 'clear'}
        onClose={() => setConfirm(null)}
        onConfirm={() => clear.mutate(undefined)}
        loading={clear.isPending}
        title="Clear the portfolio?"
        description="Every client, project, sprint, backlog item, document, risk, meeting and attachment is deleted."
        confirmLabel="Clear everything"
      />
    </div>
  )
}

function GitHubSection({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const [status, setStatus] = useState<{ configured: boolean; connected: boolean; account: { login: string; type: string } | null } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function refresh() {
    try {
      setStatus(await api('/github/status'))
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load GitHub status.')
    }
  }

  useEffect(() => { void refresh() }, [])

  async function connect() {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ url: string }>('/github/install', { method: 'POST' })
      window.location.assign(result.url)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start GitHub connection.')
      setBusy(false)
    }
  }

  async function disconnect() {
    if (!window.confirm('Disconnect this workspace from GitHub? Project repository links will remain, but GitHub data will no longer load.')) return
    setBusy(true)
    try {
      await api('/github/installation', { method: 'DELETE' })
      await refresh()
      toast('GitHub disconnected')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not disconnect GitHub.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[14px] font-semibold">GitHub</h2>
        {status?.connected ? (
          <Button size="sm" variant="danger" loading={busy} disabled={currentRole !== 'owner' && currentRole !== 'admin'} onClick={disconnect}>Disconnect</Button>
        ) : (
          <Button size="sm" variant="primary" loading={busy} disabled={!status?.configured || (currentRole !== 'owner' && currentRole !== 'admin')} onClick={connect}>Connect GitHub</Button>
        )}
      </div>
      <div className="mt-3 rounded-card border border-line p-4">
        {status?.connected ? (
          <>
            <p className="text-[13.5px] font-medium">Connected to {status.account?.login}</p>
            <p className="mt-1 text-[12.5px] text-muted">Project repository links, issue import, pull-request checks, and manual issue-state refresh are available.</p>
          </>
        ) : status?.configured ? (
          <p className="text-[12.5px] text-muted">Connect a GitHub App installation to this workspace. Only repositories granted to that App can be linked.</p>
        ) : (
          <p className="text-[12.5px] text-muted">Set GITHUB_APP_ID, GITHUB_APP_SLUG, and GITHUB_APP_PRIVATE_KEY in the server environment before connecting.</p>
        )}
        {error && <p role="alert" className="mt-2 text-[12.5px] text-danger">{error}</p>}
      </div>
    </>
  )
}

function BackupSettings({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const [retention, setRetention] = useState('30')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canManage = currentRole === 'owner' || currentRole === 'admin'

  useEffect(() => {
    void api<{ retentionDays: number }>('/backup-settings')
      .then((result) => setRetention(String(result.retentionDays)))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load backup settings.'))
      .finally(() => setLoading(false))
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const result = await api<{ retentionDays: number }>('/backup-settings', { method: 'PATCH', json: { retentionDays: Number(retention) } })
      setRetention(String(result.retentionDays))
      toast('Backup retention saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save backup settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <h2 className="text-[14px] font-semibold">Encrypted backups</h2>
      <p className="mt-1 text-[12.5px] text-muted">The scheduled backup job uses this retention setting when pruning old R2 backup sets.</p>
      <form onSubmit={save} className="mt-3 flex max-w-[360px] items-end gap-2">
        <Field label="Retention (days)" className="flex-1">
          <Input type="number" min={1} max={3650} step={1} value={retention} disabled={loading || !canManage} onChange={(event) => setRetention(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" loading={saving} disabled={loading || !canManage || !retention}>Save</Button>
      </form>
      {error && <p role="alert" className="mt-2 text-[12.5px] text-danger">{error}</p>}
      <p className="mt-2 text-[11.5px] text-faint">R2 credentials and the encryption key are configured only in the server environment, never in the browser.</p>
    </>
  )
}

// Workspace access: the delivery team and the client contacts who can read the
// portal and sign documents off.
function TeamSection({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const { data } = useMembers()
  const { data: clientData } = useClients()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [removing, setRemoving] = useState<Member | null>(null)
  const [form, setForm] = useState<{ email: string; name: string; role: MemberRole; clientId: string; password: string }>({
    email: '',
    name: '',
    role: 'delivery',
    clientId: '',
    password: '',
  })

  const canManage = currentRole === 'owner' || currentRole === 'admin'
  const clients = clientData?.items ?? []
  const members = data?.items ?? []

  const invite = useApiMutation(
    (input: { email: string; name: string; role: MemberRole; clientId: string; password: string }) =>
      api('/members', {
        method: 'POST',
        json: { email: input.email, name: input.name || null, role: input.role, clientId: input.role === 'client' ? input.clientId : null, password: input.password },
      }),
    ['members', 'me'],
    {
      onSuccess: () => {
        setInviteOpen(false)
        setForm({ email: '', name: '', role: 'delivery', clientId: '', password: '' })
        toast('Person added to the workspace')
      },
      onError: (error) => toast(error.message, 'danger'),
    },
  )
  const update = useApiMutation(
    (input: { id: string; role: MemberRole; clientId: string | null }) => api(`/members/${input.id}`, { method: 'PATCH', json: { role: input.role, clientId: input.clientId } }),
    ['members'],
    { onSuccess: () => toast('Access updated'), onError: (error) => toast(error.message, 'danger') },
  )
  const remove = useApiMutation((id: string) => api(`/members/${id}`, { method: 'DELETE' }), ['members'], {
    onSuccess: () => {
      setRemoving(null)
      toast('Access removed')
    },
    onError: (error) => toast(error.message, 'danger'),
  })

  const roleLabel = (role: MemberRole) => MEMBER_ROLES.find((option) => option.key === role)?.label ?? role

  return (
    <>
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold">
          <Users className="size-4 text-faint" />
          Team and client access
        </h2>
        {canManage && (
          <Button size="sm" variant="primary" onClick={() => setInviteOpen(true)}>
            <Plus />
            Add person
          </Button>
        )}
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        People are matched by the email they sign in with. Client contacts only see their own company’s portal and can sign off documents in review.
      </p>

      <ul className="mt-3 divide-y divide-line rounded-card border border-line">
        {members.map((member) => (
          <li key={member.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <Avatar name={member.name ?? member.email} hue={member.role === 'client' ? 160 : 215} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{member.name ?? member.email}</span>
              <span className="block truncate text-[12px] text-faint">
                {member.name ? `${member.email} · ` : ''}
                {member.clientName ? `${member.clientName} · ` : ''}
                {member.status === 'invited' ? 'Invited, not signed in yet' : member.status === 'revoked' ? 'Revoked' : 'Active'}
              </span>
            </span>
            {canManage && member.role !== 'owner' ? (
              <Select
                value={member.role}
                className="w-[132px]"
                onChange={(e) => update.mutate({ id: member.id, role: e.target.value as MemberRole, clientId: member.clientId })}
              >
                {MEMBER_ROLES.filter((option) => option.key !== 'owner').map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : (
              <Badge tone={member.role === 'owner' ? 'accent' : member.role === 'client' ? 'info' : 'neutral'}>{roleLabel(member.role)}</Badge>
            )}
            {canManage && member.role !== 'owner' && (
              <Button size="icon-sm" variant="ghost" aria-label="Remove access" onClick={() => setRemoving(member)}>
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>

      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Add someone to the workspace"
        description="They can sign in with this address straight away."
        footer={
          <>
            <Button onClick={() => setInviteOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={invite.isPending}
              disabled={!form.email.trim() || form.password.length < 12 || (form.role === 'client' && !form.clientId)}
              onClick={() => invite.mutate(form)}
            >
              Add person
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Email">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@company.com" />
          </Field>
          <Field label="Name" hint="Optional">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
          </Field>
          <Field label="Initial password" hint="At least 12 characters; share securely">
            <Input type="password" minLength={12} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as MemberRole })}>
              {MEMBER_ROLES.filter((option) => option.key !== 'owner').map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label} — {option.hint}
                </option>
              ))}
            </Select>
          </Field>
          {form.role === 'client' && (
            <Field label="Client" hint="Which company they represent">
              <Select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
                <option value="">Choose a client</option>
                {clients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
        loading={remove.isPending}
        title="Remove access?"
        description={`${removing?.name ?? removing?.email ?? 'This person'} will no longer be able to see this workspace.`}
        confirmLabel="Remove access"
      />
    </>
  )
}
