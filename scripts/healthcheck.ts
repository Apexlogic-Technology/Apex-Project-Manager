import 'dotenv/config'

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { sendMail, smtpConfig } from '../src/worker/smtp'
import type { Env } from '../src/worker/env'

const baseUrl = (process.env.HEALTHCHECK_URL ?? 'http://127.0.0.1:3001').replace(/\/+$/, '')
const recipient = process.env.MONITOR_ALERT_EMAIL
const stateFile = resolve(process.env.MONITOR_STATE_FILE ?? 'storage/monitor-state.json')
const env = {
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
  SMTP_FROM: process.env.SMTP_FROM,
  SMTP_SECURE: process.env.SMTP_SECURE,
} as Env

if (!recipient || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) throw new Error('MONITOR_ALERT_EMAIL must be a valid alert recipient.')
if (!env.SMTP_HOST || !env.SMTP_FROM) throw new Error('SMTP_HOST and SMTP_FROM are required for monitoring alerts.')

type MonitorState = { healthy: boolean; details: string; checkedAt: string }

async function check(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) })
    if (!response.ok) return `${url} returned HTTP ${response.status}`
    return null
  } catch (error) {
    return `${url} is unreachable: ${error instanceof Error ? error.message : 'network error'}`
  }
}

async function previousState(): Promise<MonitorState | null> {
  try {
    return JSON.parse(await readFile(stateFile, 'utf8')) as MonitorState
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

const failures = (await Promise.all([check(`${baseUrl}/api/health`), check(`${baseUrl}/api/ready`)])).filter((value): value is string => value !== null)
const healthy = failures.length === 0
const state: MonitorState = { healthy, details: failures.join('\n'), checkedAt: new Date().toISOString() }
const previous = await previousState()

if (previous && previous.healthy !== healthy) {
  const subject = healthy ? 'Delivery Studio is healthy again' : 'Delivery Studio health check failed'
  const text = healthy
    ? `Both liveness and PostgreSQL readiness checks recovered at ${state.checkedAt}.`
    : `The application or PostgreSQL readiness check failed at ${state.checkedAt}:\n\n${state.details}`
  await sendMail(smtpConfig(env), { to: [recipient], subject, text })
} else if (!previous && !healthy) {
  await sendMail(smtpConfig(env), {
    to: [recipient],
    subject: 'Delivery Studio health check failed',
    text: `The first health check failed at ${state.checkedAt}:\n\n${state.details}`,
  })
}

await mkdir(dirname(stateFile), { recursive: true, mode: 0o700 })
await writeFile(stateFile, `${JSON.stringify(state)}\n`, { mode: 0o600 })
console.log(`${healthy ? 'Healthy' : 'Unhealthy'}: ${healthy ? 'liveness and database readiness passed' : state.details.replace(/\n/g, '; ')}`)
