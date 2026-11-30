import type { Env } from './env'
import nodemailer from 'nodemailer'

/**
 * SMTP transport for the Node server. The protocol helpers remain injectable
 * so delivery formatting and server interaction can be tested independently.
 */

export interface SmtpSocket {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  /** Present only for plaintext sockets that can be upgraded with STARTTLS. */
  startTls?: () => SmtpSocket
  close: () => void
}

export type SmtpConnector = (hostname: string, port: number, secure: boolean) => Promise<SmtpSocket>

export interface SmtpConfig {
  host: string
  port: number
  from: string
  user?: string
  pass?: string
  secure: 'on' | 'starttls' | 'off'
}

export interface Mail {
  to: string[]
  subject: string
  text: string
}

const CRLF = '\r\n'

const utf8 = (value: string) => new TextEncoder().encode(value)

export function base64(value: string): string {
  let binary = ''
  for (const byte of utf8(value)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Heads must be ASCII; anything else is sent as RFC 2047 encoded words. */
export function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim()
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${base64(clean)}?=`
}

/** A line starting with a dot would end the DATA section early. */
export function dotStuff(body: string): string {
  return body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join(CRLF)
}

function wrapBase64(value: string, width = 76): string {
  const lines: string[] = []
  for (let i = 0; i < value.length; i += width) lines.push(value.slice(i, i + width))
  return lines.join(CRLF)
}

export function buildMessage(from: string, mail: Mail, date = new Date().toUTCString()): string {
  return [
    `Date: ${date}`,
    `From: ${encodeHeader(from)}`,
    `To: ${mail.to.map((value) => encodeHeader(value)).join(', ')}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(base64(mail.text)),
    '',
  ].join(CRLF)
}

/** `Delivery Studio <studio@example.com>` → `studio@example.com` */
export function addressOf(value: string): string {
  return (value.match(/<([^>]+)>/)?.[1] ?? value).trim()
}

interface Reply {
  code: number
  text: string
}

class Session {
  private reader: ReadableStreamDefaultReader<Uint8Array>
  private writer: WritableStreamDefaultWriter<Uint8Array>
  private decoder = new TextDecoder()
  private buffer = ''

  constructor(socket: SmtpSocket) {
    this.reader = socket.readable.getReader()
    this.writer = socket.writable.getWriter()
  }

  private async readLine(): Promise<string> {
    for (;;) {
      const index = this.buffer.indexOf(CRLF)
      if (index >= 0) {
        const line = this.buffer.slice(0, index)
        this.buffer = this.buffer.slice(index + 2)
        return line
      }
      const { value, done } = await this.reader.read()
      if (done) throw new Error('SMTP connection closed')
      this.buffer += this.decoder.decode(value, { stream: true })
    }
  }

  /** Reads a full reply, which may span several `250-…` continuation lines. */
  async readReply(): Promise<Reply> {
    let code = 0
    const text: string[] = []
    for (;;) {
      const line = await this.readLine()
      const match = /^(\d{3})([- ])/.exec(line)
      if (!match) {
        text.push(line)
        continue
      }
      code = Number(match[1])
      text.push(line.slice(4))
      if (match[2] === ' ') return { code, text: text.join('\n') }
    }
  }

  async send(payload: string): Promise<void> {
    await this.writer.write(utf8(payload))
  }

  async expect(codes: number[], step: string): Promise<Reply> {
    const reply = await this.readReply()
    if (!codes.includes(reply.code)) throw new Error(`SMTP ${step} failed (${reply.code}): ${reply.text.slice(0, 200)}`)
    return reply
  }

  async hello(domain: string): Promise<Set<string>> {
    await this.send(`EHLO ${domain}${CRLF}`)
    const reply = await this.readReply()
    if (reply.code !== 250) {
      await this.send(`HELO ${domain}${CRLF}`)
      await this.expect([250], 'HELO')
      return new Set()
    }
    return new Set(
      reply.text
        .split('\n')
        .map((line) => line.trim().toUpperCase())
        .filter(Boolean),
    )
  }

  async authenticate(config: SmtpConfig, capabilities: Set<string>): Promise<void> {
    const offered = new Set<string>()
    for (const line of capabilities) {
      if (!line.startsWith('AUTH')) continue
      for (const mechanism of line.split(/\s+/).slice(1)) offered.add(mechanism)
    }
    if (offered.has('PLAIN')) {
      await this.send(`AUTH PLAIN ${base64(`\0${config.user}\0${config.pass ?? ''}`)}${CRLF}`)
      await this.expect([235], 'AUTH PLAIN')
      return
    }
    if (offered.has('LOGIN')) {
      await this.send(`AUTH LOGIN${CRLF}`)
      await this.expect([334], 'AUTH LOGIN')
      await this.send(`${base64(config.user ?? '')}${CRLF}`)
      await this.expect([334], 'AUTH LOGIN user')
      await this.send(`${base64(config.pass ?? '')}${CRLF}`)
      await this.expect([235], 'AUTH LOGIN password')
      return
    }
    throw new Error('SMTP server does not offer AUTH PLAIN or AUTH LOGIN')
  }
}

export async function sendMail(config: SmtpConfig, mail: Mail, connector?: SmtpConnector): Promise<void> {
  const recipients = [...new Set(mail.to.map(addressOf).filter((value) => value.includes('@')))]
  if (!recipients.length) return
  if (!connector) {
    const transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure === 'on',
      requireTLS: config.secure === 'starttls',
      connectionTimeout: 20_000,
      socketTimeout: 20_000,
      ...(config.user ? { auth: { user: config.user, pass: config.pass ?? '' } } : {}),
    })
    await transport.sendMail({ from: config.from, to: recipients, subject: mail.subject, text: mail.text })
    return
  }

  let socket = await connector(config.host, config.port, config.secure === 'on')
  let session = new Session(socket)
  // A provider that stops answering should not hold the request open.
  const timer = setTimeout(() => {
    try {
      socket.close()
    } catch {
      /* already closed */
    }
  }, 20_000)

  try {
    await session.expect([220], 'greeting')
    let capabilities = await session.hello('delivery-studio.local')

    if (config.secure === 'starttls') {
      if (!capabilities.has('STARTTLS')) throw new Error('SMTP server did not offer STARTTLS on this port')
      await session.send(`STARTTLS${CRLF}`)
      await session.expect([220], 'STARTTLS')
      if (!socket.startTls) throw new Error('This SMTP socket cannot start TLS')
      socket = socket.startTls()
      session = new Session(socket)
      capabilities = await session.hello('delivery-studio.local')
    }

    if (config.user) await session.authenticate(config, capabilities)

    await session.send(`MAIL FROM:<${addressOf(config.from)}>${CRLF}`)
    await session.expect([250], 'MAIL FROM')
    for (const recipient of recipients) {
      await session.send(`RCPT TO:<${recipient}>${CRLF}`)
      await session.expect([250, 251], 'RCPT TO')
    }
    await session.send(`DATA${CRLF}`)
    await session.expect([354], 'DATA')
    // buildMessage ends with CRLF, so the terminator is exactly CRLF "." CRLF.
    await session.send(`${dotStuff(buildMessage(config.from, { ...mail, to: recipients }))}.${CRLF}`)
    await session.expect([250], 'message body')
    await session.send(`QUIT${CRLF}`)
    // Wait for the goodbye so the command has actually left the socket; a
    // server that closes without one is fine.
    await session.readReply().catch(() => undefined)
  } finally {
    clearTimeout(timer)
    try {
      socket.close()
    } catch {
      /* already closed */
    }
  }
}

export function smtpConfig(env: Env): SmtpConfig {
  const port = Number(env.SMTP_PORT ?? 587)
  const explicit = env.SMTP_SECURE
  const secure = explicit === 'on' || explicit === 'starttls' || explicit === 'off' ? explicit : port === 465 ? 'on' : 'starttls'
  return {
    host: env.SMTP_HOST!,
    port,
    from: env.SMTP_FROM!,
    user: env.SMTP_USER || undefined,
    pass: env.SMTP_PASS || undefined,
    secure,
  }
}
