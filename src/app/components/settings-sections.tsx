import { CreditCard, Image as ImageIcon, Mail, Send, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Badge, Button, Checkbox, Field, Input, Select, useToast } from './ui'
import { api, useInvalidate, useMe } from '../lib/api'
import { DOC_KINDS, PROJECT_PHASES, type EmailSettingsView, type MemberRole, type PaymentSettingsView } from '../../shared/types'

// Platform branding: the name, logo and tagline people see in the app and the
// client portal. The name is the workspace name, so it also labels exports.
export function BrandingSection({ canManage }: { canManage: boolean }) {
  const { data: me } = useMe()
  const toast = useToast()
  const invalidate = useInvalidate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const logoUrl = me?.branding?.logoUrl ?? null

  useEffect(() => {
    setName(me?.workspace.name ?? '')
    setTagline(me?.branding?.tagline ?? '')
  }, [me?.workspace.name, me?.branding?.tagline])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setError('')
    try {
      if (name.trim() !== me?.workspace.name) await api('/workspace', { method: 'PATCH', json: { name: name.trim() } })
      if (tagline.trim() !== (me?.branding?.tagline ?? '')) await api('/branding', { method: 'PATCH', json: { tagline: tagline.trim() } })
      await invalidate('me')
      toast('Branding saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save branding.')
    } finally {
      setSaving(false)
    }
  }

  async function upload(file: File) {
    setBusy(true)
    setError('')
    try {
      const form = new FormData()
      form.set('logo', file)
      await api('/branding/logo', { method: 'POST', body: form })
      await invalidate('me')
      toast('Logo updated')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not upload the logo.')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function removeLogo() {
    if (!window.confirm('Remove the logo? The default mark will be shown instead.')) return
    setBusy(true)
    try {
      await api('/branding/logo', { method: 'DELETE' })
      await invalidate('me')
      toast('Logo removed')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove the logo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2 className="text-[14px] font-semibold">Branding</h2>
      <p className="mt-1 text-[12.5px] text-muted">
        What your team and client contacts see in the app and portal. The name is also the workspace label in exports.
      </p>

      <div className="mt-3 rounded-card border border-line p-4">
        <div className="flex flex-wrap items-center gap-4">
          {logoUrl ? (
            <img src={logoUrl} alt="Workspace logo" className="size-14 rounded-card border border-line object-contain p-1" />
          ) : (
            <span className="grid size-14 place-items-center rounded-card border border-dashed border-line-strong text-faint">
              <ImageIcon className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium">Logo</p>
            <p className="text-[11.5px] text-faint">PNG, JPEG, WebP or GIF, up to 512 KB. Square images work best.</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void upload(file)
            }}
          />
          <Button size="sm" loading={busy} disabled={!canManage} onClick={() => fileRef.current?.click()}>
            <Upload />
            Upload
          </Button>
          {logoUrl && (
            <Button size="sm" variant="ghost" disabled={!canManage || busy} onClick={() => void removeLogo()}>
              Remove
            </Button>
          )}
        </div>

        <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="Platform name" hint="Sidebar, browser tab and emails">
            <Input value={name} maxLength={60} disabled={!canManage} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Tagline" hint="A short line under the name">
            <Input
              value={tagline}
              maxLength={140}
              disabled={!canManage}
              placeholder="Agile delivery, without the noise"
              onChange={(event) => setTagline(event.target.value)}
            />
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button variant="primary" type="submit" loading={saving} disabled={!canManage || !name.trim()}>
              Save branding
            </Button>
          </div>
        </form>
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-danger">
            {error}
          </p>
        )}
        {!canManage && <p className="mt-2 text-[11.5px] text-faint">Only an owner or admin can change branding.</p>}
      </div>
    </>
  )
}

// Phase gate documents. The delivery process asks for many documents, but an
// admin decides which ones actually block a phase from closing. The catalogue's
// own `gate` flags are only the starting point shown before anything is saved.
export function GateDocumentsSection({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [keys, setKeys] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const canManage = currentRole === 'owner' || currentRole === 'admin'

  useEffect(() => {
    void api<{ keys: string[] }>('/gate-documents')
      .then((result) => setKeys(result.keys))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load the gate documents.'))
      .finally(() => setLoading(false))
  }, [])

  function toggle(key: string) {
    setKeys((current) => (current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]))
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      const result = await api<{ keys: string[] }>('/gate-documents', { method: 'PATCH', json: { keys } })
      setKeys(result.keys)
      await invalidate('me', 'overview')
      toast('Gate documents saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the gate documents.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[14px] font-semibold">Phase gate documents</h2>
        <Button size="sm" variant="primary" loading={saving} disabled={!canManage || loading} onClick={() => void save()}>
          Save gate documents
        </Button>
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        Choose which documents a phase cannot close without. Everything else stays a living document, and clearing a kind means it no
        longer holds a phase back or counts as awaiting sign-off.
      </p>

      <div className="mt-3 flex flex-col gap-4 rounded-card border border-line p-4">
        {PROJECT_PHASES.map((phase) => {
          const kinds = DOC_KINDS.filter((kind) => kind.phase === phase.key)
          if (kinds.length === 0) return null
          return (
            <div key={phase.key}>
              <p className="text-[12px] font-semibold text-muted">
                {phase.number}. {phase.label}
              </p>
              <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {kinds.map((kind) => (
                  <label key={kind.key} className="flex items-center gap-2 text-[12.5px] text-fg/90">
                    <Checkbox
                      checked={keys.includes(kind.key)}
                      disabled={!canManage || loading}
                      onChange={() => toggle(kind.key)}
                    />
                    <span className="min-w-0 truncate">{kind.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {loading && <p className="mt-2 text-[11.5px] text-faint">Checking the saved set…</p>}
      {error && (
        <p role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}
      {!canManage && <p className="mt-2 text-[11.5px] text-faint">Only an owner or admin can change the phase gates.</p>}
      {canManage && keys.length === 0 && !loading && (
        <p className="mt-2 text-[11.5px] text-warning">
          No document gates a phase right now. Save this only if you really want phases to close without a signed document.
        </p>
      )}
    </>
  )
}

// Transactional email. The relay can be saved here, or supplied by the server
// environment, which takes precedence when both are set.
export function EmailSection({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const [view, setView] = useState<EmailSettingsView | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ host: '', port: '587', user: '', password: '', from: '', secure: 'starttls' })
  const canManage = currentRole === 'owner' || currentRole === 'admin'
  const fromEnvironment = view?.source === 'environment'
  const editable = canManage && !fromEnvironment

  function apply(next: EmailSettingsView) {
    setView(next)
    setForm({ host: next.host, port: String(next.port), user: next.user, password: '', from: next.from, secure: next.secure })
  }

  useEffect(() => {
    void api<EmailSettingsView>('/settings/email')
      .then(apply)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load email settings.'))
      .finally(() => setLoading(false))
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy('save')
    setError('')
    try {
      apply(await api<EmailSettingsView>('/settings/email', { method: 'PUT', json: form }))
      toast('Email settings saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save email settings.')
    } finally {
      setBusy(null)
    }
  }

  async function test() {
    setBusy('test')
    setError('')
    try {
      const result = await api<{ to: string }>('/settings/email/test', { method: 'POST', json: {} })
      toast(`Test email sent to ${result.to}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The test email could not be sent.')
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    if (!window.confirm('Remove the saved SMTP relay? Notifications and password recovery emails stop until one is configured again.')) return
    setBusy('remove')
    setError('')
    try {
      apply(await api<EmailSettingsView>('/settings/email', { method: 'DELETE' }))
      toast('Email relay removed')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove the relay.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold">
          <Mail className="size-4 text-faint" />
          Email
        </h2>
        <Badge tone={view?.configured ? 'success' : 'neutral'} dot>
          {loading ? 'Checking…' : view?.configured ? (fromEnvironment ? 'From .env' : 'Connected') : 'Not configured'}
        </Badge>
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        Notifications, invitations and password recovery go out through this SMTP relay. Values set as SMTP_HOST and SMTP_FROM in the server
        environment take precedence over this form.
      </p>

      <form onSubmit={save} className="mt-3 grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
        <Field label="SMTP host" hint="For example smtp.yourprovider.com">
          <Input value={form.host} disabled={!editable} placeholder="smtp.yourprovider.com" onChange={(event) => setForm({ ...form, host: event.target.value })} />
        </Field>
        <Field label="Port" hint="587 STARTTLS, 465 implicit TLS">
          <Input value={form.port} disabled={!editable} inputMode="numeric" onChange={(event) => setForm({ ...form, port: event.target.value })} />
        </Field>
        <Field label="Username" hint="Optional">
          <Input value={form.user} disabled={!editable} autoComplete="off" onChange={(event) => setForm({ ...form, user: event.target.value })} />
        </Field>
        <Field label="Password" hint={view?.hasPassword ? 'Saved — leave blank to keep it' : 'Optional, encrypted at rest'}>
          <Input
            type="password"
            value={form.password}
            disabled={!editable}
            autoComplete="new-password"
            placeholder={view?.hasPassword ? '••••••••' : ''}
            onChange={(event) => setForm({ ...form, password: event.target.value })}
          />
        </Field>
        <Field label="From address" hint="Shown to recipients" className="sm:col-span-2">
          <Input value={form.from} disabled={!editable} placeholder="Studio <notify@yourdomain.com>" onChange={(event) => setForm({ ...form, from: event.target.value })} />
        </Field>
        <Field label="Security">
          <Select value={form.secure} disabled={!editable} onChange={(event) => setForm({ ...form, secure: event.target.value })}>
            <option value="starttls">STARTTLS (587)</option>
            <option value="on">Implicit TLS (465)</option>
            <option value="off">None (local relay only)</option>
          </Select>
        </Field>
        <div className="flex items-end justify-end gap-2">
          <Button type="submit" variant="primary" loading={busy === 'save'} disabled={!editable || !form.host.trim() || !form.from.trim()}>
            Save
          </Button>
          <Button type="button" loading={busy === 'test'} disabled={!view?.configured} onClick={() => void test()}>
            <Send />
            Send test
          </Button>
        </div>
        {view?.source === 'saved' && canManage && (
          <div className="sm:col-span-2">
            <Button type="button" variant="ghost" size="sm" loading={busy === 'remove'} onClick={() => void remove()}>
              <Trash2 />
              Remove relay
            </Button>
          </div>
        )}
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}
      {fromEnvironment && (
        <p className="mt-2 text-[11.5px] text-faint">These values come from the server environment. Edit .env and restart the app to change them.</p>
      )}
      {!canManage && <p className="mt-2 text-[11.5px] text-faint">Only an owner or admin can change email settings.</p>}
    </>
  )
}

// Invoice payments through Paystack. The workspace bills in Ghana cedis, so a
// single currency is shown and collected; the secret key stays encrypted at
// rest and PAYSTACK_SECRET_KEY in the environment takes precedence.
export function PaymentsSection({ currentRole }: { currentRole: MemberRole }) {
  const toast = useToast()
  const [view, setView] = useState<PaymentSettingsView | null>(null)
  const [form, setForm] = useState({ publicKey: '', secretKey: '' })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState('')
  const canManage = currentRole === 'owner' || currentRole === 'admin'
  const fromEnvironment = view?.source === 'environment'
  const editable = canManage && !fromEnvironment
  const webhookUrl = typeof window === 'undefined' ? '/api/payments/paystack' : `${window.location.origin}/api/payments/paystack`

  function apply(next: PaymentSettingsView) {
    setView(next)
    setForm({ publicKey: next.publicKey, secretKey: '' })
  }

  useEffect(() => {
    void api<PaymentSettingsView>('/settings/payments')
      .then(apply)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load payment settings.'))
      .finally(() => setLoading(false))
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy('save')
    setError('')
    try {
      apply(await api<PaymentSettingsView>('/settings/payments', { method: 'PUT', json: form }))
      toast('Paystack settings saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the Paystack keys.')
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    if (!window.confirm('Remove the saved Paystack keys? Invoice payment links stop working until they are added again.')) return
    setBusy('remove')
    setError('')
    try {
      apply(await api<PaymentSettingsView>('/settings/payments', { method: 'DELETE' }))
      toast('Paystack keys removed')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove the Paystack keys.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold">
          <CreditCard className="size-4 text-faint" />
          Payments
        </h2>
        <Badge tone={view?.configured ? 'success' : 'neutral'} dot>
          {loading ? 'Checking…' : view?.configured ? (fromEnvironment ? 'From .env' : 'Connected') : 'Not configured'}
        </Badge>
      </div>
      <p className="mt-1 text-[12.5px] text-muted">
        Issue an invoice, then collect it through Paystack in the project's currency (GH₵ or USD) by card, mobile money or bank transfer. Your client pays from
        their portal, or you can open the checkout link and send it to them.
      </p>

      <form onSubmit={save} className="mt-3 grid gap-3 rounded-card border border-line p-4 sm:grid-cols-2">
        <Field label="Public key" hint="Starts with pk_test_ or pk_live_">
          <Input value={form.publicKey} disabled={!editable} autoComplete="off" placeholder="pk_live_…" onChange={(event) => setForm({ ...form, publicKey: event.target.value })} />
        </Field>
        <Field label="Secret key" hint={view?.hasSecret ? 'Saved — leave blank to keep it' : 'Encrypted at rest'}> 
          <Input
            type="password"
            value={form.secretKey}
            disabled={!editable}
            autoComplete="new-password"
            placeholder={view?.hasSecret ? '••••••••' : 'sk_live_…'}
            onChange={(event) => setForm({ ...form, secretKey: event.target.value })}
          />
        </Field>
        <div className="sm:col-span-2 rounded-control bg-surface-2/60 p-3 text-[11.5px] text-muted">
          <p className="font-medium text-fg">Webhook URL</p>
          <p className="mt-0.5 break-all font-mono text-[11px]">{webhookUrl}</p>
          <p className="mt-1">Add it in Paystack → Settings → API Keys &amp; Webhooks and enable the <span className="font-mono">charge.success</span> event. Currency follows the project: GH₵ or USD.</p>
        </div>
        <div className="flex items-end justify-end gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" loading={busy === 'save'} disabled={!editable || (!form.publicKey.trim() && !form.secretKey.trim())}>
            Save
          </Button>
          {view?.source === 'saved' && canManage && (
            <Button type="button" variant="ghost" loading={busy === 'remove'} onClick={() => void remove()}>
              <Trash2 />
              Remove keys
            </Button>
          )}
        </div>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}
      {fromEnvironment && (
        <p className="mt-2 text-[11.5px] text-faint">PAYSTACK_SECRET_KEY comes from the server environment. Edit .env and restart the app to change it.</p>
      )}
      {!canManage && <p className="mt-2 text-[11.5px] text-faint">Only an owner or admin can change payment settings.</p>}
    </>
  )
}

// How a client gets in and what they see: the three steps that turn a client
// record into a working portal account.
export function ClientOnboarding() {
  const steps = [
    ['1. Add the client', 'Clients → New client. This is the organisation projects, documents and risks roll up to.'],
    [
      '2. Give them portal access',
      'Add person above → role Client → choose the client → set a temporary password of at least 12 characters and share it with them securely.',
    ],
    [
      '3. They sign in at this same URL',
      'They land in their portal: only their own projects, sprints, shared documents, risks and ceremonies. They sign documents you put into review, and can message you or raise a support ticket from Messages.',
    ],
  ]
  return (
    <div className="mt-4 rounded-card border border-line bg-surface-2/40 p-4">
      <h3 className="text-[13px] font-semibold">Giving a client access</h3>
      <ol className="mt-2 flex flex-col gap-2 text-[12.5px] text-muted">
        {steps.map(([label, detail]) => (
          <li key={label}>
            <span className="font-medium text-fg">{label}</span> — {detail}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[12px] text-faint">
        One workspace holds every client: each client account only ever sees its own company, so you do not need a workspace per
        engagement. Create another workspace only when you want a completely separate team and billing identity.
      </p>
    </div>
  )
}
