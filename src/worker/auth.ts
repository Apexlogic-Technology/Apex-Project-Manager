import argon2 from 'argon2'
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { Hono, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Context } from 'hono'

import { resolveAccess } from './access'
import type { AppContext, Database, Env, Identity } from './env'
import { sendPasswordResetEmail } from './notify'
import { rateLimit } from './rate-limit'
import { readJson } from './request-validation'
import {
  authEmailSchema,
  authLoginSchema,
  authMfaSchema,
  authPasswordChangeSchema,
  authPasswordResetSchema,
  authTotpDisableSchema,
  authTotpSchema,
} from '../shared/validation'

export const SESSION_COOKIE = 'delivery_session'
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function cookieValue(request: Request, name: string): string | null {
  const cookie = request.headers.get('cookie')
  if (!cookie) return null
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

function secureCookie(env: Env) {
  const secure = new URL(env.APP_ORIGIN).protocol === 'https:' ? '; Secure' : ''
  return `; HttpOnly; SameSite=Lax; Path=/${secure}`
}

export function appOrigin(env: Env, request: Request): string {
  return env.APP_ORIGIN || new URL(request.url).origin
}

export function authMode(): 'password' {
  return 'password'
}

export function isSameOriginRequest(request: Request, origin: string) {
  const header = request.headers.get('origin')
  if (header !== null) return header === origin
  const referer = request.headers.get('referer')
  if (!referer) return false
  try {
    return new URL(referer).origin === origin
  } catch {
    return false
  }
}

function sessionDigest(secret: string, token: string) {
  if (secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters')
  return createHmac('sha256', secret).update(token).digest('hex')
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Encode(value: Buffer): string {
  let bits = 0
  let accumulator = 0
  let output = ''
  for (const byte of value) {
    accumulator = (accumulator << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32[(accumulator >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits) output += BASE32[(accumulator << (5 - bits)) & 31]
  return output
}

function base32Decode(value: string): Buffer {
  let bits = 0
  let accumulator = 0
  const output: number[] = []
  for (const char of value.replace(/=+$/g, '').toUpperCase()) {
    const digit = BASE32.indexOf(char)
    if (digit < 0) throw new Error('Invalid TOTP secret')
    accumulator = (accumulator << 5) | digit
    bits += 5
    if (bits >= 8) {
      output.push((accumulator >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(output)
}

function encryptionKey(secret: string): Buffer {
  if (secret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters')
  return createHmac('sha256', secret).update('delivery-studio-totp-encryption-v1').digest()
}

function encryptTotpSecret(secret: string, sessionSecret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(sessionSecret), iv)
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString('base64url')).join('.')
}

function decryptTotpSecret(value: string, sessionSecret: string): string {
  const [iv, tag, ciphertext] = value.split('.').map((part) => Buffer.from(part, 'base64url'))
  if (!iv || !tag || !ciphertext || iv.length !== 12 || tag.length !== 16) throw new Error('Invalid stored TOTP secret')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(sessionSecret), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

export function newTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

export function totpUri(secret: string, email: string): string {
  const label = encodeURIComponent(`Delivery Studio:${email}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=Delivery%20Studio&algorithm=SHA1&digits=6&period=30`
}

function totpAt(secret: string, counter: number): string {
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', base32Decode(secret)).update(message).digest()
  const offset = digest[digest.length - 1] & 15
  const binary = ((digest[offset] & 127) << 24) | ((digest[offset + 1] & 255) << 16) | ((digest[offset + 2] & 255) << 8) | (digest[offset + 3] & 255)
  return String(binary % 1_000_000).padStart(6, '0')
}

export function verifyTotpCode(secret: string, code: string, time = Date.now()): boolean {
  if (!/^\d{6}$/.test(code)) return false
  const supplied = Buffer.from(code)
  const counter = Math.floor(time / 30_000)
  for (const drift of [-1, 0, 1]) {
    const expected = Buffer.from(totpAt(secret, counter + drift))
    if (timingSafeEqual(supplied, expected)) return true
  }
  return false
}

function recoveryDigest(secret: string, code: string): string {
  return createHmac('sha256', secret).update(code.toUpperCase()).digest('hex')
}

async function createSession(c: Context<AppContext>, accountSub: string): Promise<void> {
  const db = c.get('db')
  const now = Date.now()
  const sessionToken = randomBytes(32).toString('base64url')
  const sessionId = sessionDigest(c.env.SESSION_SECRET, sessionToken)
  await db
    .prepare(`INSERT INTO sessions (id, account_sub, expires_at, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(sessionId, accountSub, now + 12 * 60 * 60 * 1000, now, now)
    .run()
  c.header('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(sessionToken)}${secureCookie(c.env)}; Max-Age=${12 * 60 * 60}`)
}

async function consumeRecoveryCode(db: Database, accountSub: string, code: string, secret: string): Promise<boolean> {
  if (!/^[A-Z0-9]{10}$/.test(code.toUpperCase())) return false
  const result = await db
    .prepare(`UPDATE totp_recovery_codes SET used_at = ? WHERE account_sub = ? AND code_hash = ? AND used_at IS NULL`)
    .bind(Date.now(), accountSub, recoveryDigest(secret, code))
    .run()
  return result.meta.changes === 1
}

export async function provisionAccount(
  db: Database,
  input: { sub?: string; email: string; name?: string | null; password: string },
) {
  const email = input.email.trim().toLowerCase()
  if (!email || input.password.length < 12 || input.password.length > 1024) {
    throw new Error('Account provisioning requires a valid email and a 12 to 1024 character password')
  }
  const found = await db.prepare(`SELECT sub FROM accounts WHERE email = ?`).bind(email).first<{ sub: string }>()
  if (found) return found.sub
  const sub = input.sub ?? crypto.randomUUID()
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id })
  await db
    .prepare(
      `INSERT INTO accounts (sub, email, name, password_hash, password_reset_required, created_at, updated_at)
       VALUES (?, ?, ?, ?, TRUE, ?, ?)
       ON CONFLICT (email) DO NOTHING`,
    )
    .bind(sub, email, input.name ?? null, passwordHash, Date.now(), Date.now())
    .run()
  const account = await db.prepare(`SELECT sub FROM accounts WHERE email = ?`).bind(email).first<{ sub: string }>()
  if (!account) throw new Error('Account provisioning failed')
  return account.sub
}

export async function currentUser(_env: Env, request: Request, db: Database): Promise<Identity | null> {
  const sessionToken = cookieValue(request, SESSION_COOKIE)
  if (!sessionToken) return null
  const sessionId = sessionDigest(_env.SESSION_SECRET, sessionToken)
  const now = Date.now()
  const row = await db
    .prepare(
      `SELECT a.sub, a.email, a.name, a.email_verified, a.picture, a.password_reset_required, COALESCE(sec.totp_enabled, FALSE) AS totp_enabled
       FROM sessions s JOIN accounts a ON a.sub = s.account_sub
       LEFT JOIN account_security sec ON sec.account_sub = a.sub
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .bind(sessionId, now)
    .first<{
      sub: string
      email: string
      name: string | null
      email_verified: boolean
      picture: string | null
      password_reset_required: boolean
      totp_enabled: boolean
    }>()
  if (!row) return null
  await db.prepare(`UPDATE sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?`).bind(now, sessionId, now - 60_000).run()
  return {
    sub: row.sub,
    email: row.email,
    name: row.name ?? undefined,
    email_verified: Boolean(row.email_verified),
    picture: row.picture ?? undefined,
    passwordResetRequired: Boolean(row.password_reset_required),
    totpEnabled: Boolean(row.totp_enabled),
  }
}

export const requireUser: MiddlewareHandler<AppContext> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const request = c.req.raw
  if (request.method !== 'GET' && request.method !== 'HEAD' && !isSameOriginRequest(request, appOrigin(c.env, request))) {
    return c.json({ error: 'Cross-origin request refused.' }, 403)
  }
  const db = c.get('db')
  const user = await currentUser(c.env, request, db)
  if (!user) return c.json({ error: 'Sign in required.' }, 401)
  if (
    user.passwordResetRequired &&
    !['/api/me', '/me', '/api/auth/change-password', '/change-password'].includes(c.req.path)
  ) {
    return c.json({ error: 'Change your initial password before continuing.' }, 403)
  }
  const access = await resolveAccess(db, user)
  c.set('identity', user)
  c.set('access', access)
  c.set('user', access.ownerSub === user.sub ? user : { ...user, sub: access.ownerSub })
  await next()
}

export function privateJson<T>(c: Context<AppContext>, body: T, status = 200) {
  c.header('Cache-Control', 'private, no-store')
  return c.json(body as never, status as never)
}

export const authRoutes = new Hono<AppContext>()
const DUMMY_PASSWORD_HASH = '$argon2id$v=19$m=65536,t=3,p=4$Cl2lGNOwaj3QtuX+DSz/5A$Y8egLShngf/na34EcVen4hPllWcJvtpQfuDJOTUHQAA'

authRoutes.use('*', bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: 'Authentication request is too large.' }, 413),
}))
authRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  if (c.req.method !== 'GET' && !isSameOriginRequest(c.req.raw, appOrigin(c.env, c.req.raw))) {
    return c.json({ error: 'Cross-origin request refused.' }, 403)
  }
  await next()
})
authRoutes.use(
  '*',
  rateLimit({
    name: 'auth',
    limit: 30,
    windowMs: 60_000,
    identity: (c) => c.req.header('x-real-ip')?.trim() || 'unknown-client',
  }),
)

authRoutes.post('/login', async (c) => {
  const parsed = await readJson(c, authLoginSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 120) : ''
  const password = typeof input.password === 'string' ? input.password : ''
  if (!email || password.length < 12 || password.length > 1024) return c.json({ error: 'Invalid email or password.' }, 401)

  const db = c.get('db')
  const account = await db
    .prepare(`SELECT sub, email, name, password_hash FROM accounts WHERE email = ?`)
    .bind(email)
    .first<{ sub: string; email: string; name: string | null; password_hash: string }>()
  const now = Date.now()
  const attempt = await db.prepare(`SELECT locked_until FROM login_attempts WHERE email = ?`).bind(email).first<{ locked_until: number | null }>()
  if (Number(attempt?.locked_until ?? 0) > now) return c.json({ error: 'Too many attempts. Try again later.' }, 429)
  const valid = await argon2.verify(account?.password_hash ?? DUMMY_PASSWORD_HASH, password).catch(() => false)
  if (!account || !valid) {
    await db
      .prepare(
        `INSERT INTO login_attempts (email, window_started_at, attempts, locked_until)
         VALUES (?, ?, 1, NULL)
         ON CONFLICT (email) DO UPDATE SET
           attempts = CASE WHEN login_attempts.window_started_at <= ? THEN 1 ELSE login_attempts.attempts + 1 END,
           window_started_at = CASE WHEN login_attempts.window_started_at <= ? THEN ? ELSE login_attempts.window_started_at END,
           locked_until = CASE WHEN login_attempts.window_started_at <= ? THEN NULL ELSE login_attempts.locked_until END`,
      )
      .bind(email, now, now - 15 * 60 * 1000, now - 15 * 60 * 1000, now, now - 15 * 60 * 1000)
      .run()
    const updated = await db.prepare(`SELECT attempts FROM login_attempts WHERE email = ?`).bind(email).first<{ attempts: number }>()
    if (Number(updated?.attempts ?? 0) >= 5) {
      await db.prepare(`UPDATE login_attempts SET locked_until = ? WHERE email = ?`).bind(now + 15 * 60 * 1000, email).run()
    }
    return c.json({ error: 'Invalid email or password.' }, 401)
  }

  await db.prepare(`DELETE FROM login_attempts WHERE email = ?`).bind(email).run()
  const security = await db
    .prepare(`SELECT totp_enabled FROM account_security WHERE account_sub = ?`)
    .bind(account.sub)
    .first<{ totp_enabled: boolean }>()
  if (security?.totp_enabled) {
    const challenge = randomBytes(32).toString('base64url')
    await db.prepare(`DELETE FROM login_challenges WHERE expires_at <= ?`).bind(now).run()
    await db
      .prepare(`INSERT INTO login_challenges (token_hash, account_sub, expires_at, created_at) VALUES (?, ?, ?, ?)`)
      .bind(sessionDigest(c.env.SESSION_SECRET, challenge), account.sub, now + 5 * 60 * 1000, now)
      .run()
    return privateJson(c, { mfaRequired: true, challenge })
  }
  await createSession(c, account.sub)
  return privateJson(c, { ok: true })
})

authRoutes.post('/login/mfa', async (c) => {
  const parsed = await readJson(c, authMfaSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  if (
    typeof input.challenge !== 'string' ||
    input.challenge.length > 128 ||
    typeof input.code !== 'string' ||
    input.code.length > 32
  ) {
    return c.json({ error: 'Invalid or expired sign-in challenge.' }, 401)
  }
  const db = c.get('db')
  const tokenHash = sessionDigest(c.env.SESSION_SECRET, input.challenge)
  const now = Date.now()
  const challenge = await db
    .prepare(`SELECT account_sub, attempts FROM login_challenges WHERE token_hash = ? AND expires_at > ?`)
    .bind(tokenHash, now)
    .first<{ account_sub: string; attempts: number }>()
  if (!challenge || Number(challenge.attempts) >= 5) return c.json({ error: 'Invalid or expired sign-in challenge.' }, 401)

  const security = await db
    .prepare(`SELECT totp_secret FROM account_security WHERE account_sub = ? AND totp_enabled = TRUE`)
    .bind(challenge.account_sub)
    .first<{ totp_secret: string }>()
  if (!security?.totp_secret) return c.json({ error: 'Invalid or expired sign-in challenge.' }, 401)

  const code = input.code.trim().toUpperCase()
  const isTotp = /^\d{6}$/.test(code)
  let valid: boolean
  if (isTotp) {
    valid = verifyTotpCode(decryptTotpSecret(security.totp_secret, c.env.SESSION_SECRET), code)
  } else {
    const recovery = await db
      .prepare(`SELECT 1 FROM totp_recovery_codes WHERE account_sub = ? AND code_hash = ? AND used_at IS NULL`)
      .bind(challenge.account_sub, recoveryDigest(c.env.SESSION_SECRET, code))
      .first()
    valid = Boolean(recovery) && /^[A-Z0-9]{10}$/.test(code)
  }
  if (!valid) {
    await db.prepare(`UPDATE login_challenges SET attempts = attempts + 1 WHERE token_hash = ?`).bind(tokenHash).run()
    return c.json({ error: 'Invalid authenticator or recovery code.' }, 401)
  }

  const consumed = await db
    .prepare(`DELETE FROM login_challenges WHERE token_hash = ? AND expires_at > ? RETURNING account_sub`)
    .bind(tokenHash, now)
    .first<{ account_sub: string }>()
  if (!consumed) return c.json({ error: 'Invalid or expired sign-in challenge.' }, 401)
  if (!isTotp) {
    const used = await consumeRecoveryCode(db, consumed.account_sub, code, c.env.SESSION_SECRET)
    if (!used) return c.json({ error: 'Invalid authenticator or recovery code.' }, 401)
  }
  await createSession(c, consumed.account_sub)
  return privateJson(c, { ok: true })
})

authRoutes.post('/password/forgot', async (c) => {
  const parsed = await readJson(c, authEmailSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 120) : ''
  if (!EMAIL_PATTERN.test(email)) return privateJson(c, { ok: true })
  const db = c.get('db')
  const now = Date.now()
  await db.prepare(`DELETE FROM password_reset_requests WHERE requested_at < ?`).bind(now - 24 * 60 * 60 * 1000).run()
  await db.prepare(`DELETE FROM password_reset_tokens WHERE expires_at <= ?`).bind(now).run()
  const lastRequest = await db.prepare(`SELECT requested_at FROM password_reset_requests WHERE email = ?`).bind(email).first<{ requested_at: number }>()
  if (lastRequest && now - Number(lastRequest.requested_at) < 5 * 60 * 1000) return privateJson(c, { ok: true })
  await db
    .prepare(
      `INSERT INTO password_reset_requests (email, requested_at) VALUES (?, ?)
       ON CONFLICT (email) DO UPDATE SET requested_at = EXCLUDED.requested_at`,
    )
    .bind(email, now)
    .run()
  const account = await db.prepare(`SELECT sub FROM accounts WHERE email = ?`).bind(email).first<{ sub: string }>()
  if (account) {
    const token = randomBytes(32).toString('base64url')
    await db
      .prepare(`INSERT INTO password_reset_tokens (token_hash, account_sub, expires_at, created_at) VALUES (?, ?, ?, ?)`)
      .bind(sessionDigest(c.env.SESSION_SECRET, token), account.sub, now + 30 * 60 * 1000, now)
      .run()
    await db.prepare(`DELETE FROM password_reset_tokens WHERE account_sub = ? AND (expires_at <= ? OR token_hash <> ?)`).bind(account.sub, now, sessionDigest(c.env.SESSION_SECRET, token)).run()
    const url = `${appOrigin(c.env, c.req.raw)}/reset-password?token=${encodeURIComponent(token)}`
    try {
      await sendPasswordResetEmail(c.env, db, email, url)
    } catch (error) {
      console.error('Password reset email failed', error instanceof Error ? error.message : error)
    }
  }
  return privateJson(c, { ok: true })
})

authRoutes.post('/password/reset', async (c) => {
  const parsed = await readJson(c, authPasswordResetSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  if (
    typeof input.token !== 'string' ||
    input.token.length > 128 ||
    typeof input.newPassword !== 'string' ||
    input.newPassword.length < 12 ||
    input.newPassword.length > 1024
  ) {
    return c.json({ error: 'Use a valid reset link and a password of at least 12 characters.' }, 400)
  }
  const db = c.get('db')
  const now = Date.now()
  const tokenHash = sessionDigest(c.env.SESSION_SECRET, input.token)
  const claimed = await db
    .prepare(`UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING account_sub`)
    .bind(now, tokenHash, now)
    .first<{ account_sub: string }>()
  if (!claimed) return c.json({ error: 'This password reset link is invalid or expired.' }, 400)
  const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id })
  await db.batch([
    db.prepare(`UPDATE accounts SET password_hash = ?, password_reset_required = FALSE, updated_at = ? WHERE sub = ?`)
      .bind(passwordHash, now, claimed.account_sub),
    db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(claimed.account_sub),
    db.prepare(`DELETE FROM password_reset_tokens WHERE account_sub = ?`).bind(claimed.account_sub),
  ])
  return privateJson(c, { ok: true })
})

authRoutes.get('/totp/status', requireUser, async (c) => {
  const row = await c
    .get('db')
    .prepare(`SELECT totp_enabled FROM account_security WHERE account_sub = ?`)
    .bind(c.get('identity').sub)
    .first<{ totp_enabled: boolean }>()
  return privateJson(c, { enabled: Boolean(row?.totp_enabled) })
})

authRoutes.post('/totp/setup', requireUser, async (c) => {
  const db = c.get('db')
  const identity = c.get('identity')
  const existing = await db
    .prepare(`SELECT totp_enabled FROM account_security WHERE account_sub = ?`)
    .bind(identity.sub)
    .first<{ totp_enabled: boolean }>()
  if (existing?.totp_enabled) return c.json({ error: 'Authenticator MFA is already enabled.' }, 409)
  const secret = newTotpSecret()
  const now = Date.now()
  await db
    .prepare(
      `INSERT INTO account_security (account_sub, pending_totp_secret, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (account_sub) DO UPDATE SET pending_totp_secret = EXCLUDED.pending_totp_secret, updated_at = EXCLUDED.updated_at`,
    )
    .bind(identity.sub, encryptTotpSecret(secret, c.env.SESSION_SECRET), now)
    .run()
  return privateJson(c, { secret, otpauthUrl: totpUri(secret, identity.email) })
})

authRoutes.post('/totp/enable', requireUser, async (c) => {
  const parsed = await readJson(c, authTotpSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const db = c.get('db')
  const identity = c.get('identity')
  const row = await db
    .prepare(`SELECT pending_totp_secret FROM account_security WHERE account_sub = ? AND totp_enabled = FALSE`)
    .bind(identity.sub)
    .first<{ pending_totp_secret: string | null }>()
  if (!row?.pending_totp_secret || typeof input.code !== 'string' || !verifyTotpCode(decryptTotpSecret(row.pending_totp_secret, c.env.SESSION_SECRET), input.code)) {
    return c.json({ error: 'Enter the current six-digit code from your authenticator app.' }, 400)
  }
  const now = Date.now()
  const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(5).toString('hex').toUpperCase())
  await db.batch([
    db.prepare(`UPDATE account_security SET totp_secret = pending_totp_secret, pending_totp_secret = NULL, totp_enabled = TRUE, updated_at = ? WHERE account_sub = ?`)
      .bind(now, identity.sub),
    db.prepare(`DELETE FROM totp_recovery_codes WHERE account_sub = ?`).bind(identity.sub),
    ...recoveryCodes.map((code) =>
      db.prepare(`INSERT INTO totp_recovery_codes (account_sub, code_hash, created_at) VALUES (?, ?, ?)`)
        .bind(identity.sub, recoveryDigest(c.env.SESSION_SECRET, code), now),
    ),
    db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(identity.sub),
  ])
  await createSession(c, identity.sub)
  return privateJson(c, { enabled: true, recoveryCodes })
})

authRoutes.post('/totp/disable', requireUser, async (c) => {
  const parsed = await readJson(c, authTotpDisableSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  if (typeof input.password !== 'string' || input.password.length > 1024 || typeof input.code !== 'string') {
    return c.json({ error: 'Enter your password and current authenticator code.' }, 400)
  }
  const db = c.get('db')
  const identity = c.get('identity')
  const [account, security] = await Promise.all([
    db.prepare(`SELECT password_hash FROM accounts WHERE sub = ?`).bind(identity.sub).first<{ password_hash: string }>(),
    db.prepare(`SELECT totp_secret FROM account_security WHERE account_sub = ? AND totp_enabled = TRUE`).bind(identity.sub).first<{ totp_secret: string }>(),
  ])
  if (
    !account ||
    !security ||
    !(await argon2.verify(account.password_hash, input.password).catch(() => false)) ||
    !verifyTotpCode(decryptTotpSecret(security.totp_secret, c.env.SESSION_SECRET), input.code)
  ) {
    return c.json({ error: 'Password or authenticator code is incorrect.' }, 400)
  }
  await db.batch([
    db.prepare(`UPDATE account_security SET totp_secret = NULL, pending_totp_secret = NULL, totp_enabled = FALSE, updated_at = ? WHERE account_sub = ?`)
      .bind(Date.now(), identity.sub),
    db.prepare(`DELETE FROM totp_recovery_codes WHERE account_sub = ?`).bind(identity.sub),
    db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(identity.sub),
  ])
  await createSession(c, identity.sub)
  return privateJson(c, { enabled: false })
})

authRoutes.post('/change-password', requireUser, async (c) => {
  const parsed = await readJson(c, authPasswordChangeSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  if (
    typeof input.currentPassword !== 'string' ||
    input.currentPassword.length > 1024 ||
    typeof input.newPassword !== 'string' ||
    input.newPassword.length < 12 ||
    input.newPassword.length > 1024
  ) {
    return c.json({ error: 'Enter the current password and a new password of 12 to 1024 characters.' }, 400)
  }
  const db = c.get('db')
  const account = await db
    .prepare(`SELECT password_hash FROM accounts WHERE sub = ?`)
    .bind(c.get('identity').sub)
    .first<{ password_hash: string }>()
  if (!account || !(await argon2.verify(account.password_hash, input.currentPassword).catch(() => false))) {
    return c.json({ error: 'Current password is incorrect.' }, 400)
  }
  const passwordHash = await argon2.hash(input.newPassword, { type: argon2.argon2id })
  const sessionToken = randomBytes(32).toString('base64url')
  const sessionId = sessionDigest(c.env.SESSION_SECRET, sessionToken)
  const now = Date.now()
  await db.batch([
    db.prepare(`UPDATE accounts SET password_hash = ?, password_reset_required = FALSE, updated_at = ? WHERE sub = ?`)
      .bind(passwordHash, now, c.get('identity').sub),
    db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(c.get('identity').sub),
    db.prepare(`INSERT INTO sessions (id, account_sub, expires_at, last_seen_at, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(sessionId, c.get('identity').sub, now + 12 * 60 * 60 * 1000, now, now),
  ])
  c.header('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(sessionToken)}${secureCookie(c.env)}; Max-Age=${12 * 60 * 60}`)
  return privateJson(c, { ok: true })
})

authRoutes.post('/logout', async (c) => {
  const db = c.get('db')
  const sessionToken = cookieValue(c.req.raw, SESSION_COOKIE)
  const sessionId = sessionToken ? sessionDigest(c.env.SESSION_SECRET, sessionToken) : null
  if (sessionId) await db.prepare(`DELETE FROM sessions WHERE id = ?`).bind(sessionId).run()
  c.header('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/${new URL(c.env.APP_ORIGIN).protocol === 'https:' ? '; Secure' : ''}; Max-Age=0`)
  return privateJson(c, { ok: true })
})
