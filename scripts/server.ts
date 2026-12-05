import 'dotenv/config'

import { access, mkdir, readFile } from 'node:fs/promises'
import { W_OK } from 'node:fs'
import { extname, relative, resolve, sep } from 'node:path'

import { serve } from '@hono/node-server'
import { Pool } from 'pg'

import { ensureSchema } from '../src/worker/db'
import { app } from '../src/worker/index'
import type { Database, Env } from '../src/worker/env'
import { PostgresDatabase } from '../src/worker/postgres'

const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST ?? '127.0.0.1'
const databaseUrl = process.env.DATABASE_URL
const sessionSecret = process.env.SESSION_SECRET ?? ''
const publicOriginValue = process.env.APP_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : `http://localhost:${port}`)
const attachmentDirectory = process.env.ATTACHMENTS_DIR ?? resolve('storage/attachments')
const poolMax = Number(process.env.PG_POOL_MAX ?? 20)
if (!databaseUrl) throw new Error('DATABASE_URL is required')
if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535')
if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 200) throw new Error('PG_POOL_MAX must be an integer between 1 and 200')
if (!publicOriginValue) throw new Error('APP_ORIGIN is required in production')
let originUrl: URL
try {
  originUrl = new URL(publicOriginValue)
} catch {
  throw new Error('APP_ORIGIN must be a valid HTTP(S) origin')
}
if (!['http:', 'https:'].includes(originUrl.protocol) || originUrl.pathname !== '/' || originUrl.search || originUrl.hash) {
  throw new Error('APP_ORIGIN must be an origin without a path, query or fragment')
}
const publicOrigin = originUrl.origin
if (process.env.NODE_ENV === 'production' && originUrl.protocol !== 'https:') {
  throw new Error('APP_ORIGIN must use HTTPS in production')
}

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : false,
  max: poolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
})
pool.on('error', (error) => console.error('Unexpected PostgreSQL pool error', error))
const database: Database = new PostgresDatabase(pool)
const env = {
  DATABASE_URL: databaseUrl,
  SESSION_SECRET: sessionSecret,
  APP_ORIGIN: publicOrigin,
  ATTACHMENTS_DIR: attachmentDirectory,
  SEED_DEMO_DATA: process.env.SEED_DEMO_DATA,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
  SMTP_FROM: process.env.SMTP_FROM,
  SMTP_SECURE: process.env.SMTP_SECURE,
  GITHUB_APP_ID: process.env.GITHUB_APP_ID,
  GITHUB_APP_SLUG: process.env.GITHUB_APP_SLUG,
  GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, '\n'),
  AI_PROVIDER: process.env.AI_PROVIDER,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  OPENROUTER_MODEL: process.env.OPENROUTER_MODEL,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
  PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY,
  RENEWALS_TOKEN: process.env.RENEWALS_TOKEN,
  DB: database,
} as Env

const clientDirectory = resolve('dist/client')
try {
  await ensureSchema(database)
  await mkdir(attachmentDirectory, { recursive: true, mode: 0o700 })
  await access(attachmentDirectory, W_OK)
  await access(resolve(clientDirectory, 'index.html'))
} catch (error) {
  await pool.end()
  throw error
}
const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

const server = serve({
  port,
  hostname: host,
  fetch: async (request) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/')) return app.fetch(request, env)

    let path: string
    try {
      path = resolve(clientDirectory, `.${decodeURIComponent(url.pathname)}`)
    } catch {
      return new Response('Bad path', { status: 400 })
    }
    const pathFromRoot = relative(clientDirectory, path)
    if (pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`)) return new Response('Not found', { status: 404 })
    if (pathFromRoot === '' || url.pathname.endsWith('/')) path = resolve(clientDirectory, 'index.html')
    try {
      const body = await readFile(path)
      return staticResponse(body, extname(path), env)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      if (extname(url.pathname)) return new Response('Not found', { status: 404 })
      const body = await readFile(resolve(clientDirectory, 'index.html'))
      return staticResponse(body, '.html', env)
    }
  },
})

console.log(`Delivery Studio listening on ${host}:${port} (${publicOrigin})`)

let shuttingDown = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`Received ${signal}; shutting down`)
    server.close(() => {
      void pool.end().catch((error) => {
        console.error('Failed to close PostgreSQL pool cleanly', error)
        process.exitCode = 1
      })
    })
  })
}

function staticResponse(body: Buffer, extension: string, env: Env) {
  const headers = new Headers({
    'Content-Type': contentTypes[extension] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'",
  })
  if (new URL(env.APP_ORIGIN).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000')
  if (extension === '.html') headers.set('Cache-Control', 'no-cache')
  else headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  return new Response(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer, { headers })
}
