import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { auditTrail } from './audit'
import { authRoutes, authMode, requireUser } from './auth'
import { requireDb } from './db'
import type { AppContext } from './env'
import { ai } from './routes/ai'
import { attachments } from './routes/attachments'
import { billing } from './routes/billing'
import { publicBranding } from './routes/branding'
import { clients } from './routes/clients'
import { documents } from './routes/documents'
import { exportRoutes } from './routes/export'
import { github } from './routes/github'
import { items } from './routes/items'
import { jobs } from './routes/jobs'
import { meetings } from './routes/meetings'
import { members } from './routes/members'
import { messages } from './routes/messages'
import { paymentWebhook } from './routes/payments'
import { portal } from './routes/portal'
import { reports } from './routes/reports'
import { settings } from './routes/settings'
import { projects } from './routes/projects'
import { services } from './routes/services'
import { risks } from './routes/risks'
import { sprints } from './routes/sprints'
import { workspace } from './routes/workspace'

const app = new Hono<AppContext>()

app.use('/api/*', bodyLimit({
  maxSize: 11 * 1024 * 1024,
  onError: (c) => c.json({ error: 'Request body exceeds the 11 MB limit.' }, 413),
}))
app.use('/api/*', async (c, next) => {
  const requestId = crypto.randomUUID()
  c.set('requestId', requestId)
  c.header('X-Request-Id', requestId)
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'DENY')
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (c.env.APP_ORIGIN.startsWith('https://')) c.header('Strict-Transport-Security', 'max-age=31536000')
  await next()
})

// Public: lets the app know how to sign in before any private call.
app.get('/api/auth/status', (c) => {
  c.header('Cache-Control', 'private, no-store')
  return c.json({ mode: authMode(), database: Boolean(c.env.DB), files: Boolean(c.env.ATTACHMENTS_DIR) })
})

app.get('/api/health', (c) => c.json({ ok: true }))
app.get('/api/ready', requireDb, async (c) => {
  await c.get('db').prepare(`SELECT 1`).first()
  return c.json({ ready: true })
})

app.use('/api/auth/*', requireDb)
app.route('/api/auth', authRoutes)

// Paystack calls this server-to-server; the signature check is its auth.
app.route('/api/payments', paymentWebhook)

// Token-protected cron work, called outside a browser session.
app.route('/api/jobs', jobs)

// The sign-in page shows the workspace name and logo before any sign-in, so
// this one read is public (the logo only, never the tagline or settings).
app.route('/api', publicBranding)

const api = new Hono<AppContext>()
// Order matters: the database must be ready before access resolution, and the
// client guard must run before any internal route.
api.use('*', requireDb, requireUser)
api.use('*', async (c, next) => {
  const access = c.get('access')
  if (access.role !== 'client') return next()
  // A client account only sees its own portal, and only the portal may accept a
  // mutation from it (signing a document).
  const path = c.req.path
  if (path === '/api/me' || path.startsWith('/api/portal')) return next()
  // The workspace logo is part of the portal's own chrome.
  if (path === '/api/branding/logo' && c.req.method === 'GET') return next()
  return c.json({ error: 'Client accounts have read-only access to the portal.' }, 403)
})
api.use('*', auditTrail)

api.route('/', workspace)
api.route('/', settings)
api.route('/clients', clients)
api.route('/projects', projects)
api.route('/sprints', sprints)
api.route('/items', items)
api.route('/documents', documents)
api.route('/risks', risks)
api.route('/meetings', meetings)
api.route('/attachments', attachments)
api.route('/ai', ai)
api.route('/billing', billing)
api.route('/services', services)
api.route('/members', members)
api.route('/', messages)
api.route('/portal', portal)
api.route('/export', exportRoutes)
api.route('/reports', reports)
api.route('/github', github)
app.route('/api', api)

app.onError((error, c) => {
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Unhandled API error',
      requestId: c.get('requestId'),
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    }),
  )
  return c.json({ error: 'Something went wrong.', requestId: c.get('requestId') }, 500)
})

app.notFound((c) => c.req.path.startsWith('/api/') ? c.json({ error: 'Not found.' }, 404) : c.json({ error: 'Page not found.' }, 404))

export { app }
