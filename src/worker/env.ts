import type { Access } from './access'

export interface Identity {
  sub: string
  name?: string
  email: string
  email_verified?: boolean
  picture?: string
  passwordResetRequired?: boolean
  totpEnabled?: boolean
}

export interface DatabaseResult {
  results: Record<string, any>[]
  success?: boolean
  meta?: { changes: number }
  rowCount?: number | null
}

export interface DatabaseStatement {
  bind(...params: unknown[]): DatabaseStatement
  first<T = Record<string, unknown>>(): Promise<T | null>
  all<T = Record<string, any>>(): Promise<Omit<DatabaseResult, 'results'> & { results: T[] }>
  run(): Promise<{ success: boolean; meta: { changes: number } }>
}

export interface Database {
  prepare(sql: string): DatabaseStatement
  batch(statements: DatabaseStatement[]): Promise<DatabaseResult[]>
}

export interface Env {
  DATABASE_URL: string
  SESSION_SECRET: string
  APP_ORIGIN: string
  ATTACHMENTS_DIR: string
  SEED_DEMO_DATA?: string
  DB?: Database
  // Transactional email over SMTP. SMTP_HOST and SMTP_FROM are required before
  // anything is sent; without them notifications are a no-op, not an error.
  // SMTP_USER/SMTP_PASS are optional for a relay that needs no auth.
  SMTP_HOST?: string
  SMTP_PORT?: string
  SMTP_USER?: string
  SMTP_PASS?: string
  SMTP_FROM?: string
  // 'on' (implicit TLS, 465), 'starttls' (587) or 'off' (plain local relay).
  // Defaults to 'on' for port 465 and 'starttls' otherwise.
  SMTP_SECURE?: string
  GITHUB_APP_ID?: string
  GITHUB_APP_SLUG?: string
  GITHUB_APP_PRIVATE_KEY?: string
  // Server-only Gemini API key for document import. Never exposed to the app.
  GEMINI_API_KEY?: string
  // Gemini model used when Gemini is the selected provider.
  GEMINI_MODEL?: string
  // Optional AI provider overrides. OpenRouter credentials may also be saved
  // encrypted in workspace settings.
  AI_PROVIDER?: string
  OPENROUTER_API_KEY?: string
  OPENROUTER_MODEL?: string
  // Paystack secret key for invoice payments. When set it overrides the key
  // saved in Settings; the workspace bills in Ghana cedis (GHS).
  PAYSTACK_SECRET_KEY?: string
  // Shared secret for the renewal invoice job. aaPanel cron calls
  // POST /api/jobs/renewals with it in x-renewals-token; without it the job
  // stops with a 503 instead of invoicing anyone.
  RENEWALS_TOKEN?: string
}

export type Variables = {
  /** Effective owner: for a member this is the workspace owner's sub. */
  user: Identity
  /** The signed-in account, unchanged. */
  identity: Identity
  access: Access
  db: Database
  requestId: string
}

export type AppContext = { Bindings: Env; Variables: Variables }
