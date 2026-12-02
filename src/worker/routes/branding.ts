import { Hono } from 'hono'

import { requireDb } from '../db'
import type { AppContext, Database } from '../env'
import { brandingFor } from '../settings'

// Public chrome for the sign-in page: the workspace name and logo, readable
// before anyone has signed in. Only the first workspace is exposed, and this is
// never per-account data.
export const publicBranding = new Hono<AppContext>()

const FALLBACK_NAME = 'Delivery Studio'

const ownerRow = (db: Database) =>
  db
    .prepare(`SELECT owner_sub, name FROM workspaces ORDER BY created_at ASC LIMIT 1`)
    .first<{ owner_sub: string; name: string }>()

publicBranding.get('/branding/public', requireDb, async (c) => {
  const row = await ownerRow(c.get('db'))
  c.header('Cache-Control', 'no-store')
  if (!row) return c.json({ name: FALLBACK_NAME, logoUrl: null })
  const branding = await brandingFor(c.get('db'), row.owner_sub)
  return c.json({
    name: row.name?.trim() || FALLBACK_NAME,
    logoUrl: branding.logo ? `/api/branding/public/logo?v=${branding.updatedAt}` : null,
  })
})

publicBranding.get('/branding/public/logo', requireDb, async (c) => {
  const db = c.get('db')
  const row = await ownerRow(db)
  if (!row) return c.json({ error: 'No logo set.' }, 404)
  const branding = await brandingFor(db, row.owner_sub)
  if (!branding.logo || !branding.logoMime) return c.json({ error: 'No logo set.' }, 404)
  const bytes = Buffer.from(branding.logo, 'base64')
  return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
    headers: {
      'Content-Type': branding.logoMime,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
})
