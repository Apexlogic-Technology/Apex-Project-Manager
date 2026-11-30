import type { Database, Env } from './env'
import { sendMail, smtpConfig } from './smtp'

// Transactional email over SMTP, submitted by the Node server. Without an
// SMTP host and sender the app simply does not send: every trigger below becomes
// a no-op and the in-app portal and activity trail stay the source of truth.
export function notificationsEnabled(env: Env): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_FROM)
}

interface EmailMessage {
  to: string[]
  subject: string
  text: string
}

async function sendEmail(env: Env, message: EmailMessage): Promise<void> {
  if (!notificationsEnabled(env)) return
  try {
    await sendMail(smtpConfig(env), message)
  } catch (error) {
    // A refused message must never fail the user's change; the log carries the
    // SMTP status line, never the credentials.
    console.error('notify', error instanceof Error ? error.message : error)
  }
}

export async function sendPasswordResetEmail(env: Env, email: string, url: string): Promise<void> {
  if (!notificationsEnabled(env)) throw new Error('SMTP is not configured for password recovery')
  await sendMail(smtpConfig(env), {
    to: [email],
    subject: 'Reset your Delivery Studio password',
    text: [
      'A password reset was requested for your Delivery Studio account.',
      `Use this one-time link within 30 minutes: ${url}`,
      'If you did not request this, you can ignore this message.',
    ].join('\n'),
  })
}

/** Runs notification work after the response, and never fails the request. */
export function inBackground(c: { executionCtx: { waitUntil: (promise: Promise<unknown>) => unknown } }, work: Promise<void>): void {
  const settled = work.catch((error) => console.error('notify', error))
  try {
    c.executionCtx.waitUntil(settled)
  } catch {
    // Unit tests and non-worker callers have no execution context.
  }
}

export async function clientContacts(db: Database, ownerSub: string, clientId: string): Promise<string[]> {
  const rows = await db
    .prepare(`SELECT email FROM members WHERE owner_sub = ? AND client_id = ? AND role = 'client' AND status <> 'revoked'`)
    .bind(ownerSub, clientId)
    .all<{ email: string }>()
  return rows.results.map((row) => row.email)
}

export async function internalContacts(db: Database, ownerSub: string): Promise<string[]> {
  const rows = await db
    .prepare(`SELECT email FROM members WHERE owner_sub = ? AND role IN ('owner','admin','delivery') AND status <> 'revoked'`)
    .bind(ownerSub)
    .all<{ email: string }>()
  return rows.results.map((row) => row.email)
}

const quote = (value: string) => `“${value}”`

/** Tells a client's contacts that a document is waiting for their sign-off. */
export async function notifyAwaitingSignoff(
  env: Env,
  db: Database,
  ownerSub: string,
  documentId: string,
  origin: string | null,
): Promise<void> {
  if (!notificationsEnabled(env)) return
  const row = await db
    .prepare(
      `SELECT d.title, p.name AS project_name, p.client_id
       FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
       WHERE d.owner_sub = ? AND d.id = ?`,
    )
    .bind(ownerSub, documentId)
    .first<{ title: string; project_name: string | null; client_id: string | null }>()
  if (!row?.client_id) return
  const to = await clientContacts(db, ownerSub, row.client_id)
  if (!to.length) return
  await sendEmail(env, {
    to,
    subject: `Ready for your sign-off: ${row.title}`,
    text: [
      `${row.title}${row.project_name ? ` on ${row.project_name}` : ''} is waiting for your sign-off.`,
      origin ? `Open the portal to review and sign it: ${origin}/` : 'Open the client portal to review and sign it.',
      '',
      'You are receiving this because you are listed as a contact on this engagement.',
    ].join('\n'),
  })
}

/** Tells the delivery team that a client has signed a document. */
export async function notifySigned(
  env: Env,
  db: Database,
  ownerSub: string,
  documentId: string,
  actorEmail: string | null,
  origin: string | null,
): Promise<void> {
  if (!notificationsEnabled(env)) return
  const row = await db
    .prepare(
      `SELECT d.title, p.id AS project_id, p.name AS project_name
       FROM documents d LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub
       WHERE d.owner_sub = ? AND d.id = ?`,
    )
    .bind(ownerSub, documentId)
    .first<{ title: string; project_id: string | null; project_name: string | null }>()
  if (!row) return
  const to = await internalContacts(db, ownerSub)
  if (!to.length) return
  await sendEmail(env, {
    to,
    subject: `Signed off: ${row.title}`,
    text: [
      `${quote(row.title)}${row.project_name ? ` on ${row.project_name}` : ''} was signed off by ${actorEmail ?? 'a client contact'}.`,
      origin ? `Open the project: ${origin}/projects/${row.project_id}` : 'Open the project to see the updated document.',
    ].join('\n'),
  })
}

/** Tells someone they have been added to a workspace. */
export async function notifyInvite(
  env: Env,
  workspaceName: string,
  email: string,
  role: string,
  clientName: string | null,
  origin: string | null,
): Promise<void> {
  if (!notificationsEnabled(env)) return
  const roleText = role === 'client' ? `a client contact${clientName ? ` for ${clientName}` : ''}` : `a ${role} in the delivery team`
  await sendEmail(env, {
    to: [email],
    subject: `You have access to ${workspaceName}`,
    text: [
      `You were added to ${workspaceName} as ${roleText}.`,
      `Sign in with this email address${origin ? ` at ${origin}/` : ' to open the workspace'}.`,
    ].join('\n'),
  })
}
