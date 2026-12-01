import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'

import type { Database, Env } from './env'
import type { SmtpConfig } from './smtp'
import type { EmailSettingsView } from '../shared/types'

// Workspace-level settings that an owner can change without editing .env:
// the logo and tagline, and the SMTP relay used for notifications. The SMTP
// password is encrypted with a key derived from SESSION_SECRET before it is
// stored; changing SESSION_SECRET means re-entering the password.

const EMAIL_KEYS = ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'] as const

function encryptionKey(secret: string): Buffer {
  if (secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters')
  return createHmac('sha256', secret).update('delivery-studio-smtp-v1').digest()
}

export function encryptSetting(value: string, secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(secret), iv)
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return ['v1', iv, cipher.getAuthTag(), ciphertext].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.')
}

export function decryptSetting(value: string, secret: string): string {
  const [version, iv, tag, ciphertext] = value.split('.')
  if (version !== 'v1' || !iv || !tag || !ciphertext) throw new Error('Stored secret is not readable')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(secret), Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8')
}

async function readSettings(db: Database, keys: readonly string[]): Promise<Record<string, string>> {
  if (!keys.length) return {}
  const rows = await db
    .prepare(`SELECT key, value FROM app_settings WHERE key IN (${keys.map(() => '?').join(', ')})`)
    .bind(...keys)
    .all<{ key: string; value: string }>()
  return Object.fromEntries(rows.results.map((row) => [row.key, row.value]))
}

async function writeSetting(db: Database, key: string, value: string | null, timestamp: number): Promise<void> {
  if (value === null) {
    await db.prepare(`DELETE FROM app_settings WHERE key = ?`).bind(key).run()
    return
  }
  await db
    .prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    )
    .bind(key, value, timestamp)
    .run()
}

const portOf = (value: string | undefined) => {
  const port = Number(value)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : 587
}

const secureOf = (value: string | undefined, port: number): SmtpConfig['secure'] =>
  value === 'on' || value === 'starttls' || value === 'off' ? value : port === 465 ? 'on' : 'starttls'

/** The relay saved in Settings, if one is complete enough to send with. */
export async function storedSmtp(db: Database, env: Env): Promise<SmtpConfig | null> {
  const values = await readSettings(db, EMAIL_KEYS)
  const host = values.smtp_host?.trim()
  const from = values.smtp_from?.trim()
  if (!host || !from) return null
  const port = portOf(values.smtp_port)
  let pass: string | undefined
  if (values.smtp_pass) {
    try {
      pass = decryptSetting(values.smtp_pass, env.SESSION_SECRET)
    } catch (error) {
      console.error('settings', error instanceof Error ? error.message : error)
    }
  }
  return {
    host,
    port,
    from,
    user: values.smtp_user?.trim() || undefined,
    pass,
    secure: secureOf(values.smtp_secure, port),
  }
}

export async function emailSettingsView(db: Database, env: Env): Promise<EmailSettingsView> {
  const values = await readSettings(db, EMAIL_KEYS)
  const saved = Boolean(values.smtp_host && values.smtp_from)
  if (env.SMTP_HOST && env.SMTP_FROM) {
    const port = portOf(env.SMTP_PORT)
    return {
      configured: true,
      source: 'environment',
      host: env.SMTP_HOST,
      port,
      from: env.SMTP_FROM,
      user: env.SMTP_USER ?? '',
      hasPassword: Boolean(env.SMTP_PASS),
      secure: secureOf(env.SMTP_SECURE, port),
    }
  }
  const port = portOf(values.smtp_port)
  return {
    configured: saved,
    source: saved ? 'saved' : 'none',
    host: values.smtp_host ?? '',
    port,
    from: values.smtp_from ?? '',
    user: values.smtp_user ?? '',
    hasPassword: Boolean(values.smtp_pass),
    secure: secureOf(values.smtp_secure, port),
  }
}

export interface SmtpInput {
  host?: string
  port?: number | string
  user?: string
  password?: string
  from?: string
  secure?: string
}

/** Saves the relay. A blank password keeps the stored one. */
export async function saveSmtp(db: Database, env: Env, input: SmtpInput): Promise<void> {
  const host = input.host?.trim().slice(0, 240) ?? ''
  const from = input.from?.trim().slice(0, 240) ?? ''
  if (!host) throw new Error('An SMTP host is required.')
  if (!from || !from.includes('@')) throw new Error('A sender address is required, for example "Studio <notify@example.com>".')
  const port = portOf(String(input.port ?? ''))
  if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new Error('That SMTP host does not look like a hostname.')
  const timestamp = Date.now()
  await writeSetting(db, 'smtp_host', host, timestamp)
  await writeSetting(db, 'smtp_port', String(port), timestamp)
  await writeSetting(db, 'smtp_from', from, timestamp)
  await writeSetting(db, 'smtp_user', input.user?.trim().slice(0, 240) || '', timestamp)
  await writeSetting(db, 'smtp_secure', secureOf(input.secure, port), timestamp)
  if (input.password) {
    await writeSetting(db, 'smtp_pass', encryptSetting(input.password.slice(0, 1024), env.SESSION_SECRET), timestamp)
  }
}

export async function clearSmtp(db: Database): Promise<void> {
  await db.prepare(`DELETE FROM app_settings WHERE key IN (${EMAIL_KEYS.map(() => '?').join(', ')})`).bind(...EMAIL_KEYS).run()
}

// Branding

export interface Branding {
  tagline: string | null
  logoUrl: string | null
  logoMime: string | null
  logo: string | null
  updatedAt: number
}

export async function brandingFor(db: Database, ownerSub: string): Promise<Branding> {
  const row = await db
    .prepare(`SELECT tagline, logo_data, logo_mime, updated_at FROM workspace_branding WHERE owner_sub = ?`)
    .bind(ownerSub)
    .first<{ tagline: string | null; logo_data: string | null; logo_mime: string | null; updated_at: number }>()
  return {
    tagline: row?.tagline ?? null,
    logo: row?.logo_data ?? null,
    logoMime: row?.logo_mime ?? null,
    logoUrl: row?.logo_data ? `/api/branding/logo?v=${Number(row.updated_at)}` : null,
    updatedAt: Number(row?.updated_at ?? 0),
  }
}

export async function workspaceNameFor(db: Database, ownerSub: string, fallback = 'Delivery Studio'): Promise<string> {
  const row = await db.prepare(`SELECT name FROM workspaces WHERE owner_sub = ?`).bind(ownerSub).first<{ name: string }>()
  return row?.name ?? fallback
}
