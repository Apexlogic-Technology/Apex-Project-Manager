import 'dotenv/config'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { createDecipheriv } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { access, mkdtemp, open, mkdir, readdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Pool } from 'pg'

const databaseUrl = process.env.RESTORE_DATABASE_URL
const attachmentDirectoryValue = process.env.RESTORE_ATTACHMENTS_DIR
const backupSet = process.env.BACKUP_SET
const endpointValue = process.env.BACKUP_R2_ENDPOINT
const bucket = process.env.BACKUP_R2_BUCKET
const accessKeyId = process.env.BACKUP_R2_ACCESS_KEY_ID
const secretAccessKey = process.env.BACKUP_R2_SECRET_ACCESS_KEY
const encryptionKey = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? '', 'base64')
if (process.env.RESTORE_CONFIRM !== 'RESTORE_TO_EMPTY_TARGET') throw new Error('Set RESTORE_CONFIRM=RESTORE_TO_EMPTY_TARGET only after reviewing the target.')
if (!databaseUrl || !attachmentDirectoryValue || !backupSet) throw new Error('RESTORE_DATABASE_URL, RESTORE_ATTACHMENTS_DIR, and BACKUP_SET are required.')
if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(backupSet)) throw new Error('BACKUP_SET must be the timestamp folder name from R2.')
if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey) throw new Error('R2 backup credentials are required.')
if (encryptionKey.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.')
const endpoint = new URL(endpointValue)
if (endpoint.protocol !== 'https:') throw new Error('BACKUP_R2_ENDPOINT must use HTTPS.')
const attachmentDirectory = resolve(attachmentDirectoryValue)

function run(command: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (part: string) => { stderr = `${stderr}${part}`.slice(-4000) })
    child.once('error', rejectRun)
    child.once('close', (code) => code === 0 ? resolveRun() : rejectRun(new Error(`${command} exited with code ${code}: ${stderr.trim()}`)))
  })
}

function pgOptions(urlValue: string) {
  const url = new URL(urlValue)
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!database || !url.hostname) throw new Error('Restore database URL must include a database and hostname.')
  return {
    args: ['--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username), '--dbname', database, '--no-owner', '--no-acl'],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: process.env.PGSSL === 'true' ? 'verify-full' : 'disable' },
  }
}

async function download(client: S3Client, key: string, destination: string): Promise<void> {
  const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  const stream = result.Body?.transformToWebStream()
  if (!stream) throw new Error(`R2 object ${key} has no readable body.`)
  await pipeline(Readable.fromWeb(stream), createWriteStream(destination))
}

async function decryptFile(source: string, destination: string): Promise<void> {
  const file = await open(source, 'r')
  try {
    const stat = await file.stat()
    if (stat.size < 32) throw new Error('Encrypted backup is truncated.')
    const header = Buffer.alloc(16)
    const tag = Buffer.alloc(16)
    const headerRead = await file.read(header, 0, 16, 0)
    const tagRead = await file.read(tag, 0, 16, stat.size - 16)
    if (headerRead.bytesRead !== 16 || tagRead.bytesRead !== 16) throw new Error('Encrypted backup is truncated.')
    if (header.subarray(0, 4).toString('ascii') !== 'DSB1') throw new Error('Encrypted backup format is unsupported.')
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, header.subarray(4))
    decipher.setAuthTag(tag)
    await pipeline(createReadStream(source, { start: 16, end: stat.size - 17 }), decipher, createWriteStream(destination))
  } finally {
    await file.close()
  }
}

async function main() {
  const scratch = await mkdtemp(join(tmpdir(), 'delivery-studio-restore-'))
  const databaseEncrypted = join(scratch, 'database.dump.enc')
  const attachmentsEncrypted = join(scratch, 'attachments.tar.gz.enc')
  const databaseDump = join(scratch, 'database.dump')
  const attachmentsArchive = join(scratch, 'attachments.tar.gz')
  const client = new S3Client({ region: 'auto', endpoint: endpoint.origin, forcePathStyle: true, credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! } })
  const targetPool = new Pool({ connectionString: databaseUrl, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : false, max: 1 })
  try {
    const existing = await targetPool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')`,
    )
    if (Number(existing.rows[0]?.count ?? 0) > 0) throw new Error('Restore target database is not empty.')
    await mkdir(attachmentDirectory, { recursive: true, mode: 0o700 })
    if ((await readdir(attachmentDirectory)).length > 0) throw new Error('Restore attachment directory is not empty.')

    const prefix = `delivery-studio/${backupSet}/`
    await download(client, `${prefix}database.dump.enc`, databaseEncrypted)
    await download(client, `${prefix}attachments.tar.gz.enc`, attachmentsEncrypted)
    await decryptFile(databaseEncrypted, databaseDump)
    await decryptFile(attachmentsEncrypted, attachmentsArchive)

    const pg = pgOptions(databaseUrl)
    await run('pg_restore', [...pg.args, '--exit-on-error', databaseDump], pg.env)
    await run('tar', ['-xzf', attachmentsArchive, '--no-same-owner', '--no-same-permissions', '-C', attachmentDirectory])
    await access(attachmentDirectory)
    console.log(`Restore completed from ${bucket}/${prefix}. Validate application readiness before routing traffic.`)
  } finally {
    client.destroy()
    await targetPool.end()
    await rm(scratch, { recursive: true, force: true })
  }
}

await main()
