import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, Database } from 'lucide-react'

import { Avatar } from '../components/ui'

// Password sign-in is limited to accounts provisioned by the workspace owner.
export function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [challenge, setChallenge] = useState('')
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  // The sign-in page shows whatever brand the workspace has saved in Settings.
  const [brand, setBrand] = useState<{ name: string; logoUrl: string | null }>({ name: 'Delivery Studio', logoUrl: null })

  useEffect(() => {
    let active = true
    fetch('/api/branding/public', { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() as Promise<{ name?: string; logoUrl?: string | null }> : null))
      .then((body) => {
        if (!active || !body) return
        setBrand({ name: body.name || 'Delivery Studio', logoUrl: body.logoUrl ?? null })
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (!response.ok) {
        const body = await response.json() as { error?: string }
        throw new Error(body.error ?? 'Sign in failed.')
      }
      const body = await response.json() as { ok?: boolean; mfaRequired?: boolean; challenge?: string }
      if (body.mfaRequired && body.challenge) {
        setChallenge(body.challenge)
        setError('')
        return
      }
      window.location.assign(window.location.pathname + window.location.search)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign in failed.')
    } finally {
      setSubmitting(false)
    }
  }

  async function submitMfa(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/auth/login/mfa', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challenge, code }),
      })
      if (!response.ok) {
        const body = await response.json() as { error?: string }
        throw new Error(body.error ?? 'Verification failed.')
      }
      window.location.assign(window.location.pathname + window.location.search)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Verification failed.')
    } finally {
      setSubmitting(false)
    }
  }

  async function requestPasswordReset(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/auth/password/forgot', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!response.ok) throw new Error('Could not submit the request. Try again later.')
      setNotice('If an account exists for that email, a password reset link will be sent.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not submit the request.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid h-full lg:grid-cols-2">
      <div className="flex flex-col justify-between p-8 sm:p-12">
        <div className="flex items-center gap-2.5">
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="h-8 w-auto max-w-[160px] object-contain" />
          ) : (
            <span className="grid size-8 place-items-center rounded-[10px] bg-fg text-white">
              <svg viewBox="0 0 24 24" className="size-4.5" fill="currentColor" aria-hidden>
                <circle cx="9" cy="9" r="3.2" />
                <path d="M3.5 19c.8-3.6 3.2-5.5 5.5-5.5s4.7 1.9 5.5 5.5z" />
                <circle cx="17" cy="8" r="2.2" />
                <path d="M14 14.5c.5-2 1.8-3 3-3s2.5 1 3 3z" />
              </svg>
            </span>
          )}
          <span className="text-[15px] font-semibold tracking-tight">{brand.name}</span>
        </div>

        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="max-w-sm">
          <h1 className="text-balance text-[34px] font-semibold leading-[1.1] tracking-[-0.025em]">Every engagement, from contract to handover</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">Projects, sprints, the document each phase asks for, risks and governance in one workspace. Sign in to open your portfolio.</p>
          {forgot ? (
            <form onSubmit={requestPasswordReset} className="mt-8 flex flex-col gap-3">
              <p className="text-[13px] leading-relaxed text-muted">Enter your account email. If it exists, we’ll send a one-time reset link.</p>
              <label className="text-[12.5px] font-medium text-muted">
                Email
                <input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent" />
              </label>
              {notice && <p role="status" className="text-[12.5px] text-success">{notice}</p>}
              {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
              <button type="submit" disabled={submitting} className="mt-1 inline-flex h-11 items-center justify-center rounded-control bg-fg px-5 text-[14px] font-medium text-white disabled:opacity-60">
                {submitting ? 'Sending...' : 'Send reset link'}
              </button>
              <button type="button" className="self-start text-[12.5px] text-muted underline" onClick={() => { setForgot(false); setNotice(''); setError('') }}>Back to sign in</button>
            </form>
          ) : challenge ? (
            <form onSubmit={submitMfa} className="mt-8 flex flex-col gap-3">
              <p className="text-[13px] leading-relaxed text-muted">Enter a code from your authenticator app{recovery ? ' or one of your recovery codes' : ''}.</p>
              <label className="text-[12.5px] font-medium text-muted">
                {recovery ? 'Recovery code' : 'Authenticator code'}
                <input
                  type="text"
                  required
                  autoComplete="one-time-code"
                  inputMode={recovery ? 'text' : 'numeric'}
                  maxLength={recovery ? 10 : 6}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent"
                />
              </label>
              {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
              <button type="submit" disabled={submitting || !code} className="mt-1 inline-flex h-11 items-center justify-center rounded-control bg-fg px-5 text-[14px] font-medium text-white disabled:opacity-60">
                {submitting ? 'Verifying...' : 'Verify and sign in'}
              </button>
              <div className="flex items-center justify-between">
                <button type="button" className="text-[12.5px] text-muted underline" onClick={() => { setRecovery(!recovery); setCode(''); setError('') }}>
                  Use {recovery ? 'authenticator' : 'recovery'} code
                </button>
                <button type="button" className="text-[12.5px] text-muted underline" onClick={() => { setChallenge(''); setCode(''); setError('') }}>Start over</button>
              </div>
            </form>
          ) : (
          <form onSubmit={submit} className="mt-8 flex flex-col gap-3">
            <label className="text-[12.5px] font-medium text-muted">
              Email
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent"
              />
            </label>
            <label className="text-[12.5px] font-medium text-muted">
              Password
              <input
                type="password"
                required
                minLength={12}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent"
              />
            </label>
            {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-control bg-fg px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#26262c] disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
              <ArrowRight className="size-4" />
            </button>
            <button type="button" className="self-start text-[12.5px] text-muted underline" onClick={() => { setForgot(true); setError(''); setNotice('') }}>
              Forgot password?
            </button>
          </form>
          )}
        </motion.div>

        <p className="text-[12.5px] text-faint">© {new Date().getFullYear()} {brand.name}</p>
      </div>

      <div className="relative hidden overflow-hidden bg-bg lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_30%,rgb(90_85_222/0.12),transparent),radial-gradient(40%_40%_at_20%_80%,rgb(29_154_102/0.1),transparent)]" />
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
          className="absolute left-16 top-1/2 w-[640px] -translate-y-1/2 rounded-card bg-surface p-5 shadow-dialog"
        >
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-semibold">Portfolio</p>
            <span className="text-[12px] text-faint">This quarter</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              ['In delivery', '6', 'text-accent'],
              ['Budget', '$1.4M', 'text-fg'],
              ['Gates signed', '12', 'text-success'],
            ].map(([label, value, tone]) => (
              <div key={label} className="rounded-[14px] bg-bg p-3">
                <p className="text-[12px] text-muted">{label}</p>
                <p className={`mt-1 text-[20px] font-semibold tracking-tight ${tone}`}>{value}</p>
              </div>
            ))}
          </div>
          <ul className="mt-4 divide-y divide-line">
            {[
              ['Meridian Banking Workspace', 'Meridian Bank', 'Sprint execution', 250],
              ['Lumen Patient Portal', 'Lumen Health', 'Release', 160],
              ['Orbital Field Operations', 'Orbital Energy', 'Planning', 30],
              ['Halcyon Design System', 'Halcyon Studio', 'Initiation', 280],
            ].map(([project, client, phase, hue]) => (
              <li key={project as string} className="flex items-center gap-3 py-2.5">
                <Avatar name={client as string} hue={hue as number} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{project}</span>
                  <span className="block truncate text-[12px] text-faint">{client}</span>
                </span>
                <span className="rounded-[8px] bg-surface-2 px-2 py-0.5 text-[12px] text-muted">{phase}</span>
              </li>
            ))}
          </ul>
        </motion.div>
      </div>
    </div>
  )
}

export function ResetPassword() {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const token = new URLSearchParams(window.location.search).get('token') ?? ''

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }
    setSubmitting(true)
    try {
      const response = await fetch('/api/auth/password/reset', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      })
      if (!response.ok) {
        const body = await response.json() as { error?: string }
        throw new Error(body.error ?? 'Password reset failed.')
      }
      setComplete(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Password reset failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid h-full place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-card border border-line bg-surface p-6">
        <h1 className="text-[22px] font-semibold tracking-tight">Reset your password</h1>
        {complete ? (
          <>
            <p className="mt-3 text-[13px] text-success">Password updated. Your other sessions have been signed out.</p>
            <a href="/" className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-control bg-fg text-[14px] font-medium text-white">Return to sign in</a>
          </>
        ) : (
          <>
            <p className="mt-2 text-[13px] text-muted">Choose a new password of at least 12 characters.</p>
            <label className="mt-5 block text-[12.5px] font-medium text-muted">
              New password
              <input type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent" />
            </label>
            <label className="mt-3 block text-[12.5px] font-medium text-muted">
              Confirm password
              <input type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent" />
            </label>
            {error && <p role="alert" className="mt-3 text-[12.5px] text-danger">{error}</p>}
            <button type="submit" disabled={submitting || !token || password.length < 12} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-control bg-fg px-5 text-[14px] font-medium text-white disabled:opacity-60">
              {submitting ? 'Updating...' : 'Update password'}
            </button>
          </>
        )}
      </form>
    </div>
  )
}

export function ChangeInitialPassword() {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      if (!response.ok) {
        const body = await response.json() as { error?: string }
        throw new Error(body.error ?? 'Password update failed.')
      }
      window.location.reload()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Password update failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid h-full place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm rounded-card border border-line bg-surface p-6">
        <h1 className="text-[22px] font-semibold tracking-tight">Set a new password</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">Your temporary password must be changed before you can use the workspace.</p>
        <label className="mt-6 block text-[12.5px] font-medium text-muted">
          Temporary password
          <input
            type="password"
            autoComplete="current-password"
            required
            maxLength={1024}
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent"
          />
        </label>
        <label className="mt-3 block text-[12.5px] font-medium text-muted">
          New password
          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={1024}
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-[14px] text-fg outline-none focus:border-accent"
          />
        </label>
        {error && <p role="alert" className="mt-3 text-[12.5px] text-danger">{error}</p>}
        <button
          type="submit"
          disabled={submitting || newPassword.length < 12}
          className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-control bg-fg px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#26262c] disabled:opacity-60"
        >
          {submitting ? 'Updating...' : 'Update password'}
        </button>
      </form>
    </div>
  )
}

export function SetupNeeded({ message }: { message: string }) {
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="max-w-md text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-card bg-surface-2 text-muted">
          <Database className="size-5" />
        </div>
        <h1 className="mt-4 text-[20px] font-semibold tracking-tight">Almost there</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">{message}</p>
        <p className="mt-4 text-[13px] text-faint">Configure DATABASE_URL and ATTACHMENTS_DIR in the server environment, then restart the application.</p>
      </div>
    </div>
  )
}
