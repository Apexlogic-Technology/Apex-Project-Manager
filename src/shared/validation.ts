import { z } from 'zod'
import {
  COMMERCIAL_MODELS,
  DOCUMENT_STATUSES,
  ITEM_STATUSES,
  ITEM_TYPES,
  MEETING_KINDS,
  PRIORITIES,
  PROJECT_PHASES,
  PROJECT_STATUSES,
  SPRINT_STATUSES,
} from './types'

const nullableText = (max: number) => z.string().max(max).nullable().optional()
const shortText = (max: number) => z.string().max(max).optional()
const enumKey = (values: readonly { key: string }[]) =>
  z.string().refine((value) => values.some((entry) => entry.key === value), 'Choose a valid option.')
const dateText = z.union([z.iso.date(), z.literal(''), z.null()]).optional()
const nonNegativeInt = z.number().int().min(0).max(2_147_483_647)
const requiredTitle = (max: number) => z.string().trim().min(1).max(max).optional()
const optionalDate = z.union([z.iso.date(), z.literal(''), z.null()]).optional()
const emailAddress = z.email().max(254)
const idText = z.string().min(1).max(128)

export const projectInputSchema = z
  .object({
    name: shortText(120),
    code: shortText(32),
    clientId: nullableText(128),
    phase: enumKey(PROJECT_PHASES).optional(),
    status: enumKey(PROJECT_STATUSES).optional(),
    commercialModel: enumKey(COMMERCIAL_MODELS).optional(),
    health: z.enum(['green', 'amber', 'red']).optional(),
    currency: z.enum(['GHS', 'USD']).optional(),
    budget: nonNegativeInt.optional(),
    spent: nonNegativeInt.optional(),
    startDate: dateText,
    targetDate: dateText,
    productOwner: nullableText(80),
    deliveryLead: nullableText(80),
    summary: nullableText(600),
  })
  .strict()

export const itemInputSchema = z
  .object({
    projectId: shortText(128),
    sprintId: nullableText(128),
    type: enumKey(ITEM_TYPES).optional(),
    title: requiredTitle(200),
    description: nullableText(4000),
    acceptance: nullableText(4000),
    priority: enumKey(PRIORITIES).optional(),
    points: nonNegativeInt.optional(),
    status: enumKey(ITEM_STATUSES).optional(),
    assignee: nullableText(80),
    position: z.number().finite().min(0).max(1_000_000).optional(),
  })
  .strict()

export const clientInputSchema = z
  .object({
    name: shortText(100),
    industry: nullableText(60),
    website: nullableText(120),
    location: nullableText(80),
    primaryContact: nullableText(80),
    email: z.union([z.email(), z.literal('')]).nullable().optional(),
    status: z.enum(['prospect', 'active', 'past']).optional(),
  })
  .strict()

export const sprintInputSchema = z
  .object({
    projectId: shortText(128),
    name: shortText(60),
    goal: nullableText(400),
    startDate: dateText,
    endDate: dateText,
    status: enumKey(SPRINT_STATUSES).optional(),
    capacity: nonNegativeInt.optional(),
  })
  .strict()

export const riskInputSchema = z
  .object({
    projectId: shortText(128),
    title: shortText(200),
    kind: z.enum(['risk', 'issue']).optional(),
    likelihood: z.number().int().min(1).max(5).optional(),
    impact: z.number().int().min(1).max(5).optional(),
    status: z.enum(['open', 'mitigating', 'closed']).optional(),
    owner: nullableText(80),
    mitigation: nullableText(2000),
  })
  .strict()

export const meetingInputSchema = z
  .object({
    projectId: shortText(128),
    kind: enumKey(MEETING_KINDS).optional(),
    title: requiredTitle(160),
    heldAt: z.number().int().min(0).max(8_640_000_000_000_000).optional(),
    attendees: nullableText(400),
    notes: nullableText(4000),
  })
  .strict()

export const documentInputSchema = z
  .object({
    projectId: shortText(128),
    kind: shortText(80),
    title: requiredTitle(160),
    owner: nullableText(80),
    body: shortText(40_000),
    status: enumKey(DOCUMENT_STATUSES).optional(),
  })
  .strict()

export const memberInputSchema = z
  .object({
    email: z.email().max(120).optional(),
    name: nullableText(80),
    role: z.enum(['admin', 'delivery', 'client']).optional(),
    clientId: nullableText(128),
    password: z.string().min(12).max(1024).optional(),
  })
  .strict()

export const authLoginSchema = z.object({ email: emailAddress, password: z.string().min(1).max(1024) }).strict()
export const authMfaSchema = z.object({ challenge: z.string().min(1).max(128), code: z.string().min(1).max(32) }).strict()
export const authEmailSchema = z.object({ email: z.string().max(2048) }).strict()
export const authPasswordResetSchema = z.object({ token: z.string().min(1).max(128), newPassword: z.string().min(12).max(1024) }).strict()
export const authTotpSchema = z.object({ code: z.string().min(1).max(32) }).strict()
export const authTotpDisableSchema = z.object({ password: z.string().min(1).max(1024), code: z.string().min(1).max(32) }).strict()
export const authPasswordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: z.string().min(12).max(1024),
}).strict()

export const workspaceNameSchema = z.object({ name: z.string().trim().min(1).max(60) }).strict()
export const gateDocumentsSchema = z.object({ keys: z.array(z.string().max(80)).max(100) }).strict()
export const backupRetentionSchema = z.object({ retentionDays: z.number().int().min(1).max(3650) }).strict()
export const brandingSchema = z.object({ tagline: z.string().max(140).optional() }).strict()
export const smtpSettingsSchema = z
  .object({
    host: z.string().max(255).optional(),
    port: z.union([z.number().int().min(1).max(65535), z.string().regex(/^\d{1,5}$/)]).optional(),
    user: z.string().max(254).optional(),
    password: z.string().max(1024).optional(),
    from: z.string().max(254).optional(),
    secure: z.enum(['on', 'starttls', 'off', '']).optional(),
  })
  .strict()
export const paystackSettingsSchema = z.object({ publicKey: z.string().max(200).optional(), secretKey: z.string().max(500).optional() }).strict()
export const aiSettingsSchema = z.object({
  provider: z.enum(['openrouter', 'gemini', '']).optional(),
  model: z.string().max(160).optional(),
  apiKey: z.string().max(1000).optional(),
}).strict()
export const emailTestSchema = z.object({ to: emailAddress.optional() }).strict()

export const deliverableCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  category: z.enum(['campaign', 'content', 'maintenance', 'reporting']).optional(),
  dueDate: optionalDate,
}).strict()
export const deliverablePatchSchema = z.object({
  status: z.enum(['planned', 'in_progress', 'done']).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  dueDate: optionalDate,
  category: z.enum(['campaign', 'content', 'maintenance', 'reporting']).optional(),
}).strict()
export const serviceInputSchema = z.object({
  clientId: nullableText(128),
  kind: z.enum(['support', 'renewal', 'marketing', 'maintenance']).optional(),
  name: requiredTitle(160),
  provider: nullableText(160),
  amountCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  currency: z.enum(['GHS', 'USD']).optional(),
  cycle: z.enum(['monthly', 'quarterly', 'yearly']).optional(),
  startDate: optionalDate,
  nextRenewal: optionalDate,
  status: z.enum(['active', 'paused', 'cancelled']).optional(),
  autoRenew: z.boolean().optional(),
  notes: nullableText(2000),
}).strict()

export const timeEntrySchema = z.object({
  projectId: z.uuid(),
  workDate: z.iso.date(),
  minutes: z.number().int().min(1).max(1440),
  description: z.string().trim().min(1).max(300),
  billable: z.boolean(),
  rateCents: z.number().int().min(0).max(100_000_000),
}).strict()
export const invoiceCreateSchema = z.object({
  projectId: z.uuid(),
  timeEntryIds: z.array(z.uuid()).max(200).optional(),
  fixedAmountCents: z.number().int().min(1).max(10_000_000_000).nullable().optional(),
  description: z.string().max(300).optional(),
  issueDate: z.iso.date().optional(),
  dueDate: optionalDate,
  taxRateBps: z.number().int().min(0).max(10_000),
  notes: z.string().max(1000).nullable().optional(),
}).strict()

export const internalThreadCreateSchema = z.object({
  clientId: idText,
  projectId: nullableText(128),
  kind: z.enum(['chat', 'ticket']).optional(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
}).strict()
export const portalThreadCreateSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
  projectId: nullableText(128),
  kind: z.enum(['chat', 'ticket']).optional(),
}).strict()
export const threadMessageSchema = z.object({ body: z.string().trim().min(1).max(4000) }).strict()
export const threadPatchSchema = z.object({
  status: z.enum(['open', 'closed']).optional(),
  priority: z.enum(['low', 'normal', 'high']).optional(),
}).strict()
export const githubRepositorySchema = z.object({ repositoryId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }).strict()
export const githubIssueNumbersSchema = z.object({
  issueNumbers: z.array(z.number().int().positive()).min(1).max(50),
}).strict()
export const aiApplySchema = z.object({
  items: z.array(z.unknown()).max(100).optional(),
  risks: z.array(z.unknown()).max(100).optional(),
}).strict()
export const aiExtractSchema = z.object({
  attachmentId: nullableText(128),
  text: z.string().max(200_000).optional(),
}).strict()
export const aiDocumentDraftSchema = z.object({
  kind: z.string().min(1).max(80),
  attachmentId: nullableText(128),
}).strict()
export const aiDocumentApplySchema = z.object({
  kind: z.string().min(1).max(80),
  body: z.string().max(40_000),
}).strict()
export const aiFollowUpExtractSchema = z.object({
  meetingId: nullableText(128),
  documentId: nullableText(128),
}).strict()
export const aiFollowUpApplySchema = z.object({
  items: z.array(z.unknown()).max(100).optional(),
  risks: z.array(z.unknown()).max(100).optional(),
  decisions: z.array(z.unknown()).max(100).optional(),
  sourceLabel: z.string().max(200).optional(),
}).strict()

export type ProjectInput = z.infer<typeof projectInputSchema>
export type ItemInput = z.infer<typeof itemInputSchema>
export type ClientInput = z.infer<typeof clientInputSchema>
export type SprintInput = z.infer<typeof sprintInputSchema>
export type RiskInput = z.infer<typeof riskInputSchema>
export type MeetingInput = z.infer<typeof meetingInputSchema>
export type DocumentInput = z.infer<typeof documentInputSchema>
export type MemberInput = z.infer<typeof memberInputSchema>
