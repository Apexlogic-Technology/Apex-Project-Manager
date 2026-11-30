import 'dotenv/config'

import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { randomBytes, createCipheriv } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { access, mkdtemp, rm, stat } from 'node:fs/promises'
import { W_OK } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { Pool } from 'pg'

import { ensureSchema } from '../src/worker/db'
import { PostgresDatabase } from '../src/worker/postgres'
import type { Database } from '../src/worker/env'

const databaseUrl = process.env.DATABASE_URL
const attachmentDirectory = resolve(process.env.ATTACHMENTS_DIR ?? '')
const endpointValue = process.env.BACKUP_R2_ENDPOINT
const bucket = process.env.BACKUP_R2_BUCKET
const accessKeyId = process.env.BACKUP_R2_ACCESS_KEY_ID
const secretAccessKey = process.env.BACKUP_R2_SECRET_ACCESS_KEY
const encryptionValue = process.env.BACKUP_ENCRYPTION_KEY ?? ''
if (!databaseUrl) throw new Error('DATABASE_URL is required for backups.')
if (!process.env.ATTACHMENTS_DIR) throw new Error('ATTACHMENTS_DIR is required for backups.')
if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey) {
  throw new Error('BACKUP_R2_ENDPOINT, BACKUP_R2_BUCKET, BACKUP_R2_ACCESS_KEY_ID, and BACKUP_R2_SECRET_ACCESS_KEY are required.')
}
const endpoint = new URL(endpointValue)
if (endpoint.protocol !== 'https:') throw new Error('BACKUP_R2_ENDPOINT must use HTTPS.')
const encryptionKey = Buffer.from(encryptionValue, 'base64')
if (encryptionKey.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.')

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (part: string) => { stderr = `${stderr}${part}`.slice(-4000) })
    child.once('error', rejectRun)
    child.once('close', (code) => {
      if (code === 0) resolveRun()
      else rejectRun(new Error(`${command} exited with code ${code}: ${stderr.trim()}`))
    })
  })
}

function pgOptions(urlValue: string) {
  const url = new URL(urlValue)
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!database || !url.hostname) throw new Error('DATABASE_URL must include a database and hostname.')
  return {
    args: ['--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username), '--dbname', database, '--no-owner', '--no-acl', '--format=custom'],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: process.env.PGSSL === 'true' ? 'verify-full' : 'disable' },
  }
}

async function encryptFile(source: string, destination: string): Promise<void> {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  const output = createWriteStream(destination)
  output.write(Buffer.concat([Buffer.from('DSB1'), iv]))
  await pipeline(createReadStream(source), cipher, output, { end: false })
  await new Promise<void>((resolveEnd, rejectEnd) => {
    output.end(cipher.getAuthTag(), (error) => error ? rejectEnd(error) : resolveEnd())
  })
}

async function main() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  const scratch = await mkdtemp(join(tmpdir(), 'delivery-studio-backup-'))
  const databaseFile = join(scratch, 'database.dump')
  const attachmentsFile = join(scratch, 'attachments.tar.gz')
  const encryptedDatabase = join(scratch, 'database.dump.enc')
  const encryptedAttachments = join(scratch, 'attachments.tar.gz.enc')
  const pool = new Pool({ connectionString: databaseUrl, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : false, max: 1 })
  const database: Database = new PostgresDatabase(pool)
  const client = new S3Client({ region: 'auto', endpoint: endpoint.origin, forcePathStyle: true, credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! } })
  try {
    await ensureSchema(database)
    await access(attachmentDirectory, W_OK)
    const setting = await pool.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'backup_retention_days'`)
    const retentionDays = Number(setting.rows[0]?.value ?? 30)
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) throw new Error('Stored backup retention setting is invalid.')

    const pg = pgOptions(databaseUrl)
    await run('pg_dump', [...pg.args, '--file', databaseFile], pg.env)
    await run('tar', ['-czf', attachmentsFile, '-C', attachmentDirectory, '.'])
    await encryptFile(databaseFile, encryptedDatabase)
    await encryptFile(attachmentsFile, encryptedAttachments)

    const prefix = `delivery-studio/${timestamp}/`
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: `${prefix}database.dump.enc`,
      Body: createReadStream(encryptedDatabase),
      ContentLength: (await stat(encryptedDatabase)).size,
      ContentType: 'application/octet-stream',
    }))
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: `${prefix}attachments.tar.gz.enc`,
      Body: createReadStream(encryptedAttachments),
      ContentLength: (await stat(encryptedAttachments)).size,
      ContentType: 'application/octet-stream',
    }))

    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000
    let continuationToken: string | undefined
    const expired: string[] = []
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: 'delivery-studio/', ContinuationToken: continuationToken }))
      for (const object of page.Contents ?? []) {
        if (object.Key && object.LastModified && object.LastModified.getTime() < cutoff) expired.push(object.Key)
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (continuationToken)
    for (const key of expired) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    console.log(`Encrypted PostgreSQL and attachment backups uploaded to ${bucket}/${prefix}; retention ${retentionDays} days; pruned ${expired.length} old objects.`)
  } finally {
    client.destroy()
    await pool.end()
    await rm(scratch, { recursive: true, force: true })
  }
}

await main()
