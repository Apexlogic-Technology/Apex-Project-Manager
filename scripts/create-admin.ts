import 'dotenv/config'

import { Pool } from 'pg'

import { provisionAccount } from '../src/worker/auth'
import { ensureSchema } from '../src/worker/db'
import { PostgresDatabase } from '../src/worker/postgres'
import type { Database } from '../src/worker/env'

const [email, ...nameParts] = process.argv.slice(2)
const name = nameParts.join(' ').trim()
const password = process.env.ADMIN_PASSWORD
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
if (!email || !name) throw new Error('Usage: npm run create-admin -- owner@example.com "Owner Name"')
if (!password || password.length < 12) throw new Error('Set ADMIN_PASSWORD to a password with at least 12 characters.')

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const db: Database = new PostgresDatabase(pool)
try {
  await ensureSchema(db)
  const existing = await db.prepare(`SELECT sub FROM accounts WHERE email = ?`).bind(email.trim().toLowerCase()).first()
  if (existing) throw new Error('An account already uses that email.')
  await provisionAccount(db, { email, name, password })
  console.log(`Administrator account provisioned for ${email.trim().toLowerCase()}.`)
} finally {
  await pool.end()
}
