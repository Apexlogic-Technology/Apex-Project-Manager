import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { api } from '../lib/api'
import { Button, Card, Field, Input, PageHeader, useToast } from '../components/ui'

type TotpSetup = { secret: string; otpauthUrl: string }

export function AccountSecurity() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [setup, setSetup] = useState<TotpSetup | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void api<{ enabled: boolean }>('/auth/totp/status')
      .then((result) => setEnabled(result.enabled))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load security settings.'))
  }, [])

  if (enabled === null) {
    return <div role={error ? 'alert' : undefined} className="p-8 text-[13px] text-muted">{error || 'Loading account security…'}</div>
  }

  async function beginSetup() {
    setBusy(true)
    setError('')
    try {
      setSetup(await api<TotpSetup>('/auth/totp/setup', { method: 'POST' }))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start MFA setup.')
    } finally {
      setBusy(false)
    }
  }

  async function enableTotp(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api<{ enabled: boolean; recoveryCodes: string[] }>('/auth/totp/enable', { method: 'POST', json: { code } })
      setEnabled(result.enabled)
      setSetup(null)
      setCode('')
      setRecoveryCodes(result.recoveryCodes)
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      toast('Authenticator MFA enabled')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not enable MFA.')
    } finally {
      setBusy(false)
    }
  }

  async function disableTotp(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api('/auth/totp/disable', { method: 'POST', json: { password, code } })
      setEnabled(false)
      setPassword('')
      setCode('')
      setRecoveryCodes([])
      await queryClient.invalidateQueries({ queryKey: ['me'] })
      toast('Authenticator MFA disabled')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not disable MFA.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-[720px] p-5 sm:p-8">
      <PageHeader title="Account security" subtitle="Protect this account with an authenticator app." />
      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-semibold">Authenticator app</h2>
            <p className="mt-1 text-[12.5px] text-muted">{enabled ? 'MFA is enabled for this account.' : 'MFA is not enabled for this account.'}</p>
          </div>
          {!enabled && !setup && <Button variant="primary" onClick={beginSetup} loading={busy}>Set up MFA</Button>}
        </div>

        {setup && (
          <form onSubmit={enableTotp} className="mt-5 border-t border-line pt-4">
            <p className="text-[13px] text-muted">Add this account to an authenticator app using the setup key or URI, then enter the current six-digit code.</p>
            <Field label="Setup key" hint="Keep this secret. Anyone with it can generate sign-in codes.">
              <Input readOnly value={setup.secret} className="font-mono" />
            </Field>
            <details className="mt-3 text-[12px] text-muted">
              <summary className="cursor-pointer">Manual setup URI</summary>
              <p className="mt-2 break-all font-mono">{setup.otpauthUrl}</p>
            </details>
            <Field label="Authenticator code" className="mt-4">
              <Input required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} />
            </Field>
            <Button className="mt-3" variant="primary" type="submit" loading={busy} disabled={code.length !== 6}>Verify and enable</Button>
          </form>
        )}

        {enabled && (
          <form onSubmit={disableTotp} className="mt-5 border-t border-line pt-4">
            <p className="text-[13px] text-muted">Disabling MFA requires your password and a current authenticator code. Existing sessions will be revoked.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
              <Field label="Authenticator code"><Input inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} /></Field>
            </div>
            <Button className="mt-3" variant="danger" type="submit" loading={busy} disabled={!password || code.length !== 6}>Disable MFA</Button>
          </form>
        )}

        {recoveryCodes.length > 0 && (
          <div className="mt-5 rounded-card border border-warning/40 bg-warning/5 p-4">
            <h3 className="text-[13px] font-semibold">Save your recovery codes now</h3>
            <p className="mt-1 text-[12px] text-muted">Each code works once. They will not be shown again.</p>
            <pre className="mt-3 grid grid-cols-2 gap-2 whitespace-pre-wrap font-mono text-[13px]">{recoveryCodes.join('\n')}</pre>
            <Button className="mt-3" onClick={async () => {
              await navigator.clipboard.writeText(recoveryCodes.join('\n'))
              toast('Recovery codes copied')
            }}>Copy codes</Button>
          </div>
        )}
        {error && <p role="alert" className="mt-4 text-[12.5px] text-danger">{error}</p>}
      </Card>
    </div>
  )
}
