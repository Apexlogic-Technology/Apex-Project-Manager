import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'

export function attachmentPath(directory: string, key: string) {
  const base = resolve(directory)
  const path = resolve(base, key)
  if (path !== base && !path.startsWith(`${base}${sep}`)) throw new Error('Invalid attachment path')
  return path
}

export async function writeAttachment(directory: string, key: string, content: Uint8Array) {
  const path = attachmentPath(directory, key)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, { mode: 0o600 })
}

export async function deleteAttachments(directory: string, keys: string[]) {
  await Promise.all(
    keys.map(async (key) => {
      try {
        await unlink(attachmentPath(directory, key))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }),
  )
}
