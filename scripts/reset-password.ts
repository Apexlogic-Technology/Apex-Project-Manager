import 'dotenv/config'

import argon2 from 'argon2'
import { Pool } from 'pg'

import type { Database } from '../src/worker/env'
import { PostgresDatabase } from '../src/worker/postgres'

const email = process.argv[2]?.trim().toLowerCase()
const password = process.env.RESET_PASSWORD
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required')
if (!email) throw new Error('Usage: npm run reset-password -- person@example.com')
if (!password || password.length < 12 || password.length > 1024) {
  throw new Error('Set RESET_PASSWORD to a temporary password between 12 and 1024 characters.')
}

const pool = new Pool({ connectionString: databaseUrl })
const db: Database = new PostgresDatabase(pool)
try {
  const account = await db.prepare(`SELECT sub FROM accounts WHERE email = ?`).bind(email).first<{ sub: string }>()
  if (!account) throw new Error(`No account found for ${email}`)
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id })
  const now = Date.now()
  await db.batch([
    db.prepare(`UPDATE accounts SET password_hash = ?, password_reset_required = TRUE, updated_at = ? WHERE sub = ?`)
      .bind(passwordHash, now, account.sub),
    db.prepare(`DELETE FROM sessions WHERE account_sub = ?`).bind(account.sub),
  ])
  console.log(`Temporary password set for ${email}; the account must change it at next sign-in.`)
} finally {
  await pool.end()
}
