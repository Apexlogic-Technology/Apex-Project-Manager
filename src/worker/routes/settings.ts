import { Hono } from 'hono'

import { canManageMembers } from '../access'
import { aiSettingsSchema, brandingSchema, emailTestSchema, paystackSettingsSchema, smtpSettingsSchema } from '../../shared/validation'
import { readJson } from '../request-validation'
import { privateJson } from '../auth'
import type { AppContext } from '../env'
import { sendTestEmail } from '../notify'
import {
  aiSettingsView,
  brandingFor,
  clearAiSettings,
  clearPaystack,
  clearSmtp,
  emailSettingsView,
  paymentSettingsView,
  saveAiSettings,
  savePaystack,
  saveSmtp,
} from '../settings'

// Branding and email settings. Both are workspace-wide, so only an owner or an
// admin can change them; the logo itself is readable by client accounts so the
// portal can show the same brand.
export const settings = new Hono<AppContext>()

const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const LOGO_BYTES = 512 * 1024

function manager(c: { get: (key: 'access') => Parameters<typeof canManageMembers>[0] }) {
  return canManageMembers(c.get('access'))
}

settings.get('/branding', async (c) => {
  const branding = await brandingFor(c.get('db'), c.get('access').ownerSub)
  return privateJson(c, { tagline: branding.tagline, logoUrl: branding.logoUrl })
})

settings.patch('/branding', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change branding.' }, 403)
  const parsed = await readJson(c, brandingSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const tagline = typeof input.tagline === 'string' ? input.tagline.trim().slice(0, 140) : ''
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  await db
    .prepare(
      `INSERT INTO workspace_branding (owner_sub, tagline, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (owner_sub) DO UPDATE SET tagline = EXCLUDED.tagline, updated_at = EXCLUDED.updated_at`,
    )
    .bind(owner, tagline || null, Date.now())
    .run()
  const branding = await brandingFor(db, owner)
  return privateJson(c, { tagline: branding.tagline, logoUrl: branding.logoUrl })
})

settings.post('/branding/logo', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change branding.' }, 403)
  const form = await c.req.formData()
  const file = form.get('logo')
  // Duck-type the upload: the multipart parser's File class is not always the
  // same constructor as the global one, so `instanceof File` can reject a
  // perfectly valid image.
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    return c.json({ error: 'Choose an image file.' }, 400)
  }
  if (!LOGO_TYPES.has(file.type)) return c.json({ error: 'Use a PNG, JPEG, WebP or GIF image.' }, 400)
  if (file.size > LOGO_BYTES) return c.json({ error: 'The logo must be 512 KB or smaller.' }, 400)
  const data = Buffer.from(await file.arrayBuffer()).toString('base64')
  const db = c.get('db')
  const owner = c.get('access').ownerSub
  await db
    .prepare(
      `INSERT INTO workspace_branding (owner_sub, logo_data, logo_mime, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (owner_sub) DO UPDATE SET logo_data = EXCLUDED.logo_data, logo_mime = EXCLUDED.logo_mime, updated_at = EXCLUDED.updated_at`,
    )
    .bind(owner, data, file.type, Date.now())
    .run()
  const branding = await brandingFor(db, owner)
  return privateJson(c, { logoUrl: branding.logoUrl })
})

settings.delete('/branding/logo', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change branding.' }, 403)
  await c
    .get('db')
    .prepare(`UPDATE workspace_branding SET logo_data = NULL, logo_mime = NULL, updated_at = ? WHERE owner_sub = ?`)
    .bind(Date.now(), c.get('access').ownerSub)
    .run()
  return privateJson(c, { ok: true })
})

settings.get('/branding/logo', async (c) => {
  const branding = await brandingFor(c.get('db'), c.get('access').ownerSub)
  if (!branding.logo || !branding.logoMime) return c.json({ error: 'No logo set.' }, 404)
  const bytes = Buffer.from(branding.logo, 'base64')
  return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
    headers: {
      'Content-Type': branding.logoMime,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
})

settings.get('/settings/email', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can view email settings.' }, 403)
  return privateJson(c, await emailSettingsView(c.get('db'), c.env))
})

settings.put('/settings/email', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change email settings.' }, 403)
  if (c.env.SMTP_HOST && c.env.SMTP_FROM) {
    return c.json({ error: 'SMTP_HOST and SMTP_FROM are set in the server environment, which takes precedence. Clear them to manage email here.' }, 409)
  }
  const parsed = await readJson(c, smtpSettingsSchema)
  if (!parsed.success) return parsed.response
  try {
    await saveSmtp(c.get('db'), c.env, parsed.data)
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not save the email settings.' }, 400)
  }
  return privateJson(c, await emailSettingsView(c.get('db'), c.env))
})

settings.delete('/settings/email', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change email settings.' }, 403)
  await clearSmtp(c.get('db'))
  return privateJson(c, await emailSettingsView(c.get('db'), c.env))
})

settings.get('/settings/payments', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can view payment settings.' }, 403)
  return privateJson(c, await paymentSettingsView(c.get('db'), c.env))
})

settings.put('/settings/payments', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change payment settings.' }, 403)
  const parsed = await readJson(c, paystackSettingsSchema)
  if (!parsed.success) return parsed.response
  try {
    await savePaystack(c.get('db'), c.env, parsed.data)
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not save the Paystack keys.' }, 400)
  }
  return privateJson(c, await paymentSettingsView(c.get('db'), c.env))
})

settings.delete('/settings/payments', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change payment settings.' }, 403)
  await clearPaystack(c.get('db'))
  return privateJson(c, await paymentSettingsView(c.get('db'), c.env))
})

settings.get('/settings/ai', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can view AI settings.' }, 403)
  return privateJson(c, await aiSettingsView(c.get('db'), c.env))
})

settings.put('/settings/ai', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change AI settings.' }, 403)
  const parsed = await readJson(c, aiSettingsSchema)
  if (!parsed.success) return parsed.response
  try {
    await saveAiSettings(c.get('db'), c.env, parsed.data)
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not save AI settings.' }, 400)
  }
  return privateJson(c, await aiSettingsView(c.get('db'), c.env))
})

settings.delete('/settings/ai', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can change AI settings.' }, 403)
  await clearAiSettings(c.get('db'))
  return privateJson(c, await aiSettingsView(c.get('db'), c.env))
})

settings.post('/settings/email/test', async (c) => {
  if (!manager(c)) return c.json({ error: 'Only an owner or admin can test email.' }, 403)
  const parsed = await readJson(c, emailTestSchema)
  if (!parsed.success) return parsed.response
  const input = parsed.data
  const requested = typeof input.to === 'string' ? input.to.trim() : ''
  const to = requested || c.get('identity').email
  if (!to) return c.json({ error: 'No address to send the test to.' }, 400)
  try {
    await sendTestEmail(c.env, c.get('db'), to)
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'The test message could not be sent.' }, 502)
  }
  return privateJson(c, { ok: true, to })
})
