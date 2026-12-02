import type { Attachment } from '../../shared/types'

/** The formats the server sends to Gemini directly. Word files must be PDFs. */
export const isAiSource = (file: Attachment) =>
  file.mime === 'application/pdf' || file.mime.startsWith('text/') || /\.(pdf|txt|md|csv|json)$/i.test(file.name)
