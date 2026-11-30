import { createServer, type Socket } from 'node:net'
import { afterEach, expect, test } from 'vitest'

import { addressOf, base64, buildMessage, dotStuff, encodeHeader, sendMail, type SmtpConfig, type SmtpSocket } from '../src/worker/smtp'

test('message headers stay ASCII and bodies survive dot-stuffing', () => {
  expect(addressOf('Delivery Studio <notify@example.test>')).toBe('notify@example.test')
  expect(addressOf('notify@example.test')).toBe('notify@example.test')

  expect(encodeHeader('Signed off: SOW')).toBe('Signed off: SOW')
  const encoded = encodeHeader('Signed off: “SOW”')
  expect(encoded.startsWith('=?UTF-8?B?')).toBe(true)
  expect(Buffer.from(encoded.slice(10, -2), 'base64').toString('utf8')).toBe('Signed off: “SOW”')

  expect(dotStuff('.hidden\nvisible')).toBe('..hidden\r\nvisible')

  const message = buildMessage('Delivery Studio <notify@example.test>', { to: ['a@example.test'], subject: 'Hello', text: 'Body' }, 'Mon, 01 Jan 2024 00:00:00 GMT')
  expect(message).toContain('From: Delivery Studio <notify@example.test>\r\n')
  expect(message).toContain('Subject: Hello\r\n')
  expect(message).toContain('\r\n\r\n')
  expect(message.endsWith('\r\n')).toBe(true)
  expect(Buffer.from(message.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8')).toBe('Body')
})

interface Sink {
  port: number
  messages: string[]
  commands: string[]
  auth: string[]
  close: () => Promise<void>
}

/** A tiny SMTP server good enough to check what the client puts on the wire. */
async function startSink(): Promise<Sink> {
  const messages: string[] = []
  const commands: string[] = []
  const auth: string[] = []
  const sockets = new Set<Socket>()

  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.write('220 sink ESMTP\r\n')
    let buffer = ''
    let data = false
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      for (;;) {
        if (data) {
          const end = buffer.indexOf('\r\n.\r\n')
          if (end < 0) return
          messages.push(buffer.slice(0, end))
          buffer = buffer.slice(end + 5)
          data = false
          socket.write('250 2.0.0 queued\r\n')
          continue
        }
        const index = buffer.indexOf('\r\n')
        if (index < 0) return
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const verb = line.split(' ')[0].toUpperCase()
        commands.push(line)
        if (verb === 'EHLO') {
          socket.write('250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n')
        } else if (verb === 'AUTH') {
          auth.push(line)
          socket.write(line.toUpperCase().startsWith('AUTH PLAIN') ? '235 2.7.0 authenticated\r\n' : '334 VXNlcm5hbWU6\r\n')
        } else if (verb === 'DATA') {
          data = true
          socket.write('354 go ahead\r\n')
        } else if (verb === 'QUIT') {
          socket.write('221 bye\r\n')
          socket.end()
        } else {
          socket.write('250 2.1.0 ok\r\n')
        }
      }
    })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port

  return {
    port,
    messages,
    commands,
    auth,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

function nodeConnector(socket: Socket): SmtpSocket {
  return {
    readable: new ReadableStream<Uint8Array>({
      start(controller) {
        socket.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
        socket.on('end', () => controller.close())
        socket.on('error', (error) => controller.error(error))
      },
    }),
    writable: new WritableStream<Uint8Array>({
      write(chunk) {
        socket.write(Buffer.from(chunk))
      },
    }),
    close: () => socket.destroy(),
  }
}

let sink: Sink | undefined
afterEach(async () => {
  await sink?.close()
  sink = undefined
})

test('sends one SMTP transaction with auth, recipients and an encoded body', async () => {
  sink = await startSink()
  const config: SmtpConfig = {
    host: '127.0.0.1',
    port: sink.port,
    from: 'Delivery Studio <notify@example.test>',
    user: 'smtp-user',
    pass: 'smtp-pass',
    secure: 'off',
  }

  const { connect } = await import('node:net')
  await sendMail(
    config,
    { to: ['one@example.test', 'two@example.test', 'one@example.test'], subject: 'Ready for sign-off', text: 'Hello,\n.please sign\n' },
    async () => nodeConnector(connect({ host: '127.0.0.1', port: sink!.port }) as Socket),
  )

  expect(sink.auth).toHaveLength(1)
  expect(sink.auth[0]).toContain('AUTH PLAIN')
  expect(Buffer.from(sink.auth[0].split(' ')[2], 'base64').toString('utf8')).toBe('\0smtp-user\0smtp-pass')
  expect(sink.commands).toEqual([
    'EHLO delivery-studio.local',
    expect.stringContaining('AUTH PLAIN'),
    'MAIL FROM:<notify@example.test>',
    'RCPT TO:<one@example.test>',
    'RCPT TO:<two@example.test>',
    'DATA',
    'QUIT',
  ])

  expect(sink.messages).toHaveLength(1)
  const message = sink.messages[0]
  expect(message).toContain('Subject: Ready for sign-off')
  expect(message).toContain('To: one@example.test, two@example.test')
  // The body is base64, so it needs no dot-stuffing; the helper is covered above.
  expect(message).not.toContain('please sign')
  const body = message.split('\r\n\r\n')[1].replace(/\r\n/g, '')
  expect(Buffer.from(body, 'base64').toString('utf8')).toBe('Hello,\n.please sign\n')
})

test('connection failures reject so the caller can log them', async () => {
  await expect(
    sendMail({ host: 'smtp.example.test', port: 587, from: 'Studio <s@example.test>', secure: 'off' }, { to: ['x@example.test'], subject: 'x', text: 'x' }, async () => {
      throw new Error('connect ECONNREFUSED')
    }),
  ).rejects.toThrow('ECONNREFUSED')
})

test('base64 handles non-ASCII text', () => {
  expect(Buffer.from(base64('héllo — ok'), 'base64').toString('utf8')).toBe('héllo — ok')
})
