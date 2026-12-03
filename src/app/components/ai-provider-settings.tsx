import { Bot, KeyRound, RotateCcw, Save } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api, useInvalidate } from '../lib/api'
import { Badge, Button, Field, Input, Select, useToast } from './ui'

type AiSettings = {
  provider: 'gemini' | 'openrouter'
  model: string
  configured: boolean
  source: 'environment' | 'saved' | 'none'
  hasApiKey: boolean
  providerLocked: boolean
  modelLocked: boolean
  keyLocked: boolean
  openrouterModelLocked: boolean
  geminiModelLocked: boolean
  openrouterKeyLocked: boolean
  geminiKeyLocked: boolean
}

const defaultModels = {
  gemini: 'gemini-2.5-flash',
  openrouter: 'openai/gpt-4o-mini',
}

export function AiProviderSettings({ canManage }: { canManage: boolean }) {
  const toast = useToast()
  const invalidate = useInvalidate()
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [provider, setProvider] = useState<AiSettings['provider']>('openrouter')
  const [model, setModel] = useState(defaultModels.openrouter)
  const [apiKey, setApiKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function refresh() {
    try {
      const current = await api<AiSettings>('/settings/ai')
      setSettings(current)
      setProvider(current.provider)
      setModel(current.model)
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load AI settings.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const result = await api<AiSettings>('/settings/ai', {
        method: 'PUT',
        json: { provider, model, apiKey },
      })
      setSettings(result)
      setProvider(result.provider)
      setModel(result.model)
      setApiKey('')
      await invalidate('me')
      toast('AI provider settings saved')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save AI settings.')
    } finally {
      setSaving(false)
    }
  }

  async function reset() {
    setSaving(true)
    setError('')
    try {
      const result = await api<AiSettings>('/settings/ai', { method: 'DELETE' })
      setSettings(result)
      setProvider(result.provider)
      setModel(result.model)
      setApiKey('')
      await invalidate('me')
      toast('AI settings reset to server configuration')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reset AI settings.')
    } finally {
      setSaving(false)
    }
  }

  const keyIsLocked = provider === 'gemini' ? settings?.geminiKeyLocked : settings?.openrouterKeyLocked
  const modelIsLocked = provider === 'gemini' ? settings?.geminiModelLocked : settings?.openrouterModelLocked
  const providerIsLocked = settings?.providerLocked ?? false

  return (
    <div className="rounded-card border border-line bg-surface">
      <div className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-5">
        <span className="grid size-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent">
          <Bot className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[14px] font-semibold">AI provider</h2>
            {settings && (
              <Badge tone={settings.configured ? 'success' : 'neutral'} dot>
                {settings.configured ? `Connected · ${settings.provider === 'openrouter' ? 'OpenRouter' : 'Gemini'}` : 'Not configured'}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
            Choose the model that analyses pasted notes, project files and document drafts. Credentials stay on the server.
          </p>
        </div>
      </div>

      <form onSubmit={save} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <Field label="Provider" hint={providerIsLocked ? 'AI_PROVIDER is set by the server.' : undefined}>
          <Select
            value={provider}
            disabled={loading || !canManage || providerIsLocked}
            onChange={(event) => {
              const next = event.target.value as AiSettings['provider']
              setProvider(next)
              setModel(defaultModels[next])
            }}
          >
            <option value="openrouter">OpenRouter · 400+ models</option>
            <option value="gemini">Google Gemini</option>
          </Select>
        </Field>
        <Field label="Model ID" hint={modelIsLocked ? 'Model is managed by the server environment.' : 'Use a provider model ID, e.g. openai/gpt-4o-mini'}>
          <Input value={model} disabled={loading || !canManage || Boolean(modelIsLocked)} onChange={(event) => setModel(event.target.value)} maxLength={160} />
        </Field>

        {provider === 'openrouter' ? (
          <Field
            label="OpenRouter API key"
            hint={
              keyIsLocked
                ? 'OPENROUTER_API_KEY is managed by the server environment.'
                : settings?.hasApiKey && settings.source === 'saved'
                  ? 'A key is saved. Enter a new value only to replace it.'
                  : 'Create a key in your OpenRouter account; it is encrypted before storage.'
            }
            className="sm:col-span-2"
          >
            <Input
              type="password"
              autoComplete="new-password"
              placeholder={settings?.hasApiKey ? 'Key saved securely' : 'sk-or-v1-…'}
              value={apiKey}
              disabled={loading || !canManage || Boolean(keyIsLocked)}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </Field>
        ) : (
          <div className="sm:col-span-2 rounded-control border border-line bg-bg/60 px-3 py-2.5 text-[12.5px] leading-relaxed text-muted">
            Gemini credentials are configured server-side with <span className="font-mono text-fg">GEMINI_API_KEY</span>. The model can be
            selected here unless <span className="font-mono text-fg">GEMINI_MODEL</span> is set.
          </div>
        )}

        {settings?.source === 'environment' && (
          <p className="sm:col-span-2 inline-flex items-center gap-2 text-[12px] text-muted">
            <KeyRound className="size-3.5" />
            Credentials are currently supplied by the server environment.
          </p>
        )}
        {error && <p role="alert" className="sm:col-span-2 rounded-control border border-danger/20 bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p>}

        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" loading={saving} disabled={loading || !canManage || !model.trim() || Boolean(keyIsLocked && apiKey)}>
            <Save />
            Save provider
          </Button>
          {settings?.source === 'saved' && canManage && (
            <Button type="button" loading={saving} disabled={loading} onClick={() => void reset()}>
              <RotateCcw />
              Reset to server
            </Button>
          )}
          {!canManage && <span className="text-[12px] text-faint">Only workspace owners and admins can change AI settings.</span>}
        </div>
      </form>
    </div>
  )
}
