// Types shared by the server API and the app.

export type ProjectPhase =
  | 'pre_engagement'
  | 'initiation'
  | 'planning'
  | 'execution'
  | 'release'
  | 'governance'
  | 'closure'

export interface PhaseMeta {
  key: ProjectPhase
  label: string
  number: number
  summary: string
  gate: string
}

// The seven phases of an agile software engagement. Governance runs alongside
// delivery, so a project can sit in it while a long-running service is in
// steady state.
export const PROJECT_PHASES: PhaseMeta[] = [
  {
    key: 'pre_engagement',
    number: 0,
    label: 'Pre-engagement',
    summary: 'Discovery, commercial model and contracting.',
    gate: 'Signed contract with flexible scope',
  },
  { key: 'initiation', number: 1, label: 'Initiation', summary: 'Vision, stakeholders, team and kickoff.', gate: 'Charter agreed and team formed' },
  { key: 'planning', number: 2, label: 'Planning', summary: 'Backlog, roadmap, architecture and readiness.', gate: 'Backlog and definition of done agreed' },
  { key: 'execution', number: 3, label: 'Sprint execution', summary: 'Sprints delivering a usable increment each time.', gate: 'Sprint review accepted by the client' },
  { key: 'release', number: 4, label: 'Release', summary: 'UAT, go-live, deployment and hypercare.', gate: 'UAT signed off and live' },
  { key: 'governance', number: 5, label: 'Governance', summary: 'Status, budget, scope and risk control.', gate: 'Status and budget on track' },
  { key: 'closure', number: 6, label: 'Closure', summary: 'Handover, training, SLA and final acceptance.', gate: 'Handover accepted' },
]

export const phaseMeta = (phase: string): PhaseMeta => PROJECT_PHASES.find((p) => p.key === phase) ?? PROJECT_PHASES[2]

// Document catalog. Every document called for by the delivery process has a
// home here. `gate` is only the starting point: an owner or admin chooses
// which kinds a phase cannot close without in Settings.
export interface DocKindMeta {
  key: string
  label: string
  phase: ProjectPhase
  gate?: boolean
  hint: string
  outline: string[]
}

export const DOC_KINDS: DocKindMeta[] = [
  // Phase 0 — Pre-engagement and contracting
  {
    key: 'sow',
    label: 'Statement of Work',
    phase: 'pre_engagement',
    gate: true,
    hint: 'Scope, deliverables, commercial model, acceptance and payment terms.',
    outline: ['Scope and out-of-scope', 'Commercial model and payment schedule', 'Acceptance process and change control'],
  },
  {
    key: 'msa',
    label: 'Master Services Agreement',
    phase: 'pre_engagement',
    gate: true,
    hint: 'The standing contract covering liability, IP, confidentiality and termination.',
    outline: ['Services and term', 'IP, liability and indemnities', 'Termination and dispute resolution'],
  },
  {
    key: 'nda',
    label: 'Non-disclosure Agreement',
    phase: 'pre_engagement',
    hint: 'Mutual confidentiality before discovery material is shared.',
    outline: ['Confidential information definition', 'Obligations and duration', 'Return or destruction of material'],
  },
  {
    key: 'agile_agreement',
    label: 'Agile Working Agreement',
    phase: 'pre_engagement',
    hint: 'How change requests, acceptance and payments work when scope is flexible.',
    outline: ['Fixed constraints (budget or time)', 'Backlog ownership and change requests', 'Acceptance and payment cadence'],
  },

  // Phase 1 — Initiation
  {
    key: 'charter',
    label: 'Project Charter',
    phase: 'initiation',
    gate: true,
    hint: 'Mandate, objectives, stakeholders, constraints and success criteria.',
    outline: ['Problem, goals and measurable success criteria', 'Scope boundaries and constraints', 'Governance and decision rights'],
  },
  {
    key: 'vision',
    label: 'Product Vision Statement',
    phase: 'initiation',
    hint: 'Who the product is for, what it does and why it matters.',
    outline: ['Target users and their problem', 'Vision statement', 'What success looks like in twelve months'],
  },
  {
    key: 'stakeholders',
    label: 'Stakeholder Register',
    phase: 'initiation',
    hint: 'Everyone with an interest, their influence and how to engage them.',
    outline: ['Stakeholder list and roles', 'Influence and interest', 'Engagement approach'],
  },
  {
    key: 'raci',
    label: 'RACI Matrix',
    phase: 'initiation',
    hint: 'Who is responsible, accountable, consulted and informed per activity.',
    outline: ['Delivery activities', 'Client-side Product Owner and decision authority', 'Escalation path'],
  },
  {
    key: 'communication_plan',
    label: 'Communication Plan',
    phase: 'initiation',
    hint: 'Ceremonies, reporting cadence and the channels the team uses.',
    outline: ['Ceremony calendar', 'Status reporting and audience', 'Escalation and response times'],
  },

  // Phase 2 — Planning and discovery
  {
    key: 'backlog',
    label: 'Product Backlog',
    phase: 'planning',
    gate: true,
    hint: 'Prioritized epics and user stories with acceptance criteria.',
    outline: ['Epics and outcomes', 'Prioritised stories with acceptance criteria', 'MoSCoW or value-to-effort rationale'],
  },
  {
    key: 'roadmap',
    label: 'Product Roadmap',
    phase: 'planning',
    hint: 'Story map, MVP definition and release-level milestones.',
    outline: ['MVP scope and out-of-scope', 'Release themes by milestone', 'Dependencies and assumptions'],
  },
  {
    key: 'requirements',
    label: 'High-Level Requirements / Epics',
    phase: 'planning',
    hint: 'Workshop output, functional and non-functional requirements.',
    outline: ['Functional requirements', 'Non-functional requirements and constraints', 'Open questions from discovery'],
  },
  {
    key: 'architecture',
    label: 'Architecture Overview',
    phase: 'planning',
    gate: true,
    hint: 'System shape, integrations, data model and environments.',
    outline: ['Context and component diagram', 'Data model and integrations', 'Environments, CI/CD and observability'],
  },
  {
    key: 'adr',
    label: 'Architecture Decision Records',
    phase: 'planning',
    hint: 'Each significant decision with context, options and consequences.',
    outline: ['Decision list with dates', 'Options considered and trade-offs', 'Consequences and follow-ups'],
  },
  {
    key: 'risk_register',
    label: 'Risk Register',
    phase: 'planning',
    gate: true,
    hint: 'Technical and delivery risks with likelihood, impact and mitigation.',
    outline: ['Risk inventory', 'Likelihood and impact ratings', 'Mitigation owners and review cadence'],
  },
  {
    key: 'definition',
    label: 'Definition of Ready / Done',
    phase: 'planning',
    gate: true,
    hint: 'The team agreement for when a story can start and when it is finished.',
    outline: ['Definition of Ready', 'Definition of Done', 'Review and test evidence required'],
  },
  {
    key: 'release_plan',
    label: 'Release Plan',
    phase: 'planning',
    hint: 'Sprint cadence, release dates and the content of each increment.',
    outline: ['Sprint length and calendar', 'Release content and sequencing', 'Environments and cut-over windows'],
  },
  {
    key: 'test_strategy',
    label: 'Test Strategy',
    phase: 'planning',
    hint: 'What is automated, what is manual and where quality gates sit.',
    outline: ['Test levels and ownership', 'Automation and CI gates', 'Performance, accessibility and security testing'],
  },
  {
    key: 'security_checklist',
    label: 'Security & Compliance Checklist',
    phase: 'planning',
    hint: 'Data protection, access control and regulatory obligations.',
    outline: ['Data classification and protection', 'Authentication, authorisation and audit', 'Regulatory and privacy obligations'],
  },

  // Phase 3 — Sprint execution
  {
    key: 'sprint_backlog',
    label: 'Sprint Backlog',
    phase: 'execution',
    hint: 'The stories committed to the current sprint, with owners.',
    outline: ['Sprint goal', 'Committed items and estimates', 'Capacity and dependencies'],
  },
  {
    key: 'sprint_goal',
    label: 'Sprint Goal',
    phase: 'execution',
    hint: 'One sentence the whole sprint serves.',
    outline: ['Goal statement', 'Why it matters now', 'How the demo will prove it'],
  },
  {
    key: 'burndown',
    label: 'Burndown / Burnup Chart',
    phase: 'execution',
    hint: 'Remaining work against time, updated daily.',
    outline: ['Baseline and current line', 'Scope changes during the sprint', 'Trend notes'],
  },
  {
    key: 'velocity',
    label: 'Velocity Report',
    phase: 'execution',
    hint: 'Completed points per sprint and the forecast it supports.',
    outline: ['Last six sprints', 'Forecast and confidence', 'Actions when velocity drops'],
  },
  {
    key: 'review_notes',
    label: 'Sprint Review Notes',
    phase: 'execution',
    hint: 'What was demoed, client feedback and accepted work.',
    outline: ['Demonstrated increment', 'Client feedback and decisions', 'Follow-up stories added'],
  },
  {
    key: 'retro',
    label: 'Retrospective Actions',
    phase: 'execution',
    hint: 'What went well, what did not and the actions owned by the team.',
    outline: ['What went well', 'What to improve', 'Actions, owners and dates'],
  },
  {
    key: 'tech_design',
    label: 'Technical Design Doc',
    phase: 'execution',
    hint: 'Design for a complex story or integration before it is built.',
    outline: ['Problem and constraints', 'Proposed design and data flow', 'Alternatives and risks'],
  },
  {
    key: 'api_docs',
    label: 'API Documentation',
    phase: 'execution',
    hint: 'Endpoints, payloads and error handling, ideally generated from OpenAPI.',
    outline: ['Endpoint catalogue', 'Auth and error model', 'Versioning and deprecation'],
  },
  {
    key: 'test_report',
    label: 'Test Cases and Test Report',
    phase: 'execution',
    hint: 'Executed cases, coverage and defects found.',
    outline: ['Coverage summary', 'Executed cases and results', 'Open defects and waivers'],
  },
  {
    key: 'bug_log',
    label: 'Bug Log',
    phase: 'execution',
    hint: 'Defects with severity, owner, reproduction and status.',
    outline: ['Open defects by severity', 'Reproduction steps', 'Fix and retest status'],
  },

  // Phase 4 — Release and deployment
  {
    key: 'uat',
    label: 'UAT Plan and Sign-off',
    phase: 'release',
    gate: true,
    hint: 'Acceptance scenarios, participants and formal client sign-off.',
    outline: ['Scenarios and expected results', 'Participants and schedule', 'Result and formal sign-off'],
  },
  {
    key: 'release_notes',
    label: 'Release Notes',
    phase: 'release',
    hint: 'What changed for users, and anything they must do.',
    outline: ['Features and fixes', 'Breaking changes and migrations', 'Known issues and workarounds'],
  },
  {
    key: 'runbook',
    label: 'Deployment Runbook',
    phase: 'release',
    hint: 'Step-by-step deployment, checks and contacts.',
    outline: ['Pre-deployment checks', 'Deployment steps', 'Verification and on-call contacts'],
  },
  {
    key: 'rollback',
    label: 'Rollback Plan',
    phase: 'release',
    hint: 'How to return to the previous release, and when to decide.',
    outline: ['Trigger conditions', 'Rollback steps and data handling', 'Decision owner and communication'],
  },
  {
    key: 'go_live',
    label: 'Go-Live Checklist',
    phase: 'release',
    hint: 'The last gate before production traffic.',
    outline: ['Approvals in place', 'Monitoring, alerts and access', 'Hypercare staffing and hours'],
  },
  {
    key: 'user_manual',
    label: 'User Manual and Training',
    phase: 'release',
    hint: 'Task-based guidance and training material for end users.',
    outline: ['Key user journeys', 'Training sessions and recordings', 'Support channel'],
  },
  {
    key: 'admin_guide',
    label: 'Admin / Operations Guide',
    phase: 'release',
    hint: 'Configuration, permissions, backups and routine operations.',
    outline: ['Configuration and feature flags', 'Users, roles and permissions', 'Backups, restores and monitoring'],
  },

  // Phase 5 — Governance
  {
    key: 'status_report',
    label: 'Status Report',
    phase: 'governance',
    hint: 'Progress, burn, risks and decisions needed from the client.',
    outline: ['Progress against plan', 'Budget and burn', 'Risks, issues and asks'],
  },
  {
    key: 'issue_log',
    label: 'Issue Log',
    phase: 'governance',
    hint: 'Live issues with owner, severity and resolution.',
    outline: ['Open issues and impact', 'Owner and target date', 'Resolution notes'],
  },
  {
    key: 'change_log',
    label: 'Change Request Log',
    phase: 'governance',
    hint: 'Every scope or budget change, with the trade-off it caused.',
    outline: ['Change requested and reason', 'Impact on scope, budget and date', 'Decision and approver'],
  },
  {
    key: 'burn_tracker',
    label: 'Budget / Burn Tracker',
    phase: 'governance',
    hint: 'Spend against budget, forecast to completion and margin.',
    outline: ['Budget and spent to date', 'Forecast to complete', 'Variance and corrective action'],
  },
  {
    key: 'minutes',
    label: 'Meeting Minutes',
    phase: 'governance',
    hint: 'Decisions and actions from status and steering meetings.',
    outline: ['Attendees and agenda', 'Decisions', 'Actions with owners'],
  },
  {
    key: 'decision_log',
    label: 'Decision Log',
    phase: 'governance',
    hint: 'Every material decision, who made it and why.',
    outline: ['Decision and context', 'Options and rationale', 'Owner and date'],
  },

  // Phase 6 — Handover and closure
  {
    key: 'handover',
    label: 'Handover Document',
    phase: 'closure',
    gate: true,
    hint: 'Source code, credentials, infrastructure and documentation inventory.',
    outline: ['Repositories and pipelines', 'Environments, credentials and access', 'Documentation map'],
  },
  {
    key: 'acceptance',
    label: 'Final Acceptance Certificate',
    phase: 'closure',
    gate: true,
    hint: 'Formal client acceptance of the delivered scope.',
    outline: ['Delivered scope', 'Accepted exceptions and waivers', 'Sign-off by both parties'],
  },
  {
    key: 'lessons',
    label: 'Lessons Learned Report',
    phase: 'closure',
    hint: 'What the project retrospective concluded and what changes next time.',
    outline: ['What worked', 'What to change', 'Actions for the next engagement'],
  },
  {
    key: 'sla',
    label: 'Support / SLA Agreement',
    phase: 'closure',
    hint: 'Response times, coverage hours and maintenance scope.',
    outline: ['Coverage hours and response targets', 'Maintenance scope and exclusions', 'Escalation and reporting'],
  },
  {
    key: 'closure',
    label: 'Project Closure Report',
    phase: 'closure',
    hint: 'Final financials, outcomes and the record that the project is closed.',
    outline: ['Outcomes against success criteria', 'Final budget and invoicing', 'Archive and closure approvals'],
  },
]

export type DocKind = string

export const docMeta = (kind: string): DocKindMeta =>
  DOC_KINDS.find((d) => d.key === kind) ?? {
    key: kind,
    label: kind.replace(/_/g, ' '),
    phase: 'planning',
    hint: '',
    outline: [],
  }

export const documentsForPhase = (phase: ProjectPhase) => DOC_KINDS.filter((d) => d.phase === phase)
// What the phase gates start as. The workspace setting saved by an admin
// replaces this list, so the app never enforces a hardcoded gate.
export const DEFAULT_GATE_DOCUMENTS = DOC_KINDS.filter((d) => d.gate).map((d) => d.key)

// Projects

export type ProjectStatus = 'proposal' | 'active' | 'on_hold' | 'closed'
export const PROJECT_STATUSES: { key: ProjectStatus; label: string; tone: 'neutral' | 'info' | 'success' | 'warning' }[] = [
  { key: 'proposal', label: 'Proposal', tone: 'neutral' },
  { key: 'active', label: 'Active', tone: 'success' },
  { key: 'on_hold', label: 'On hold', tone: 'warning' },
  { key: 'closed', label: 'Closed', tone: 'neutral' },
]

export type CommercialModel = 'time_materials' | 'fixed_sprint' | 'fixed_release' | 'fixed_scope'
export const COMMERCIAL_MODELS: { key: CommercialModel; label: string }[] = [
  { key: 'time_materials', label: 'Time & materials' },
  { key: 'fixed_sprint', label: 'Fixed price per sprint' },
  { key: 'fixed_release', label: 'Fixed price per release' },
  { key: 'fixed_scope', label: 'Fixed scope' },
]

export type ProjectHealth = 'green' | 'amber' | 'red'
export const PROJECT_HEALTH: { key: ProjectHealth; label: string; tone: 'success' | 'warning' | 'danger' }[] = [
  { key: 'green', label: 'On track', tone: 'success' },
  { key: 'amber', label: 'At risk', tone: 'warning' },
  { key: 'red', label: 'Off track', tone: 'danger' },
]

export interface Client {
  id: string
  name: string
  industry: string | null
  website: string | null
  location: string | null
  primaryContact: string | null
  email: string | null
  status: 'prospect' | 'active' | 'past'
  hue: number
  createdAt: number
  updatedAt: number
  projectCount?: number
  activeCount?: number
  contractValue?: number
}

export type Currency = 'GHS' | 'USD'
export const CURRENCIES: { key: Currency; label: string; symbol: string }[] = [
  { key: 'GHS', label: 'Ghana cedi (GH₵)', symbol: 'GH₵' },
  { key: 'USD', label: 'US dollar ($)', symbol: '$' },
]

export interface Project {
  id: string
  clientId: string | null
  clientName?: string | null
  name: string
  code: string
  phase: ProjectPhase
  status: ProjectStatus
  commercialModel: CommercialModel
  health: ProjectHealth
  currency: Currency
  budget: number
  spent: number
  startDate: string | null
  targetDate: string | null
  productOwner: string | null
  deliveryLead: string | null
  summary: string | null
  createdAt: number
  updatedAt: number
  openItems?: number
  doneItems?: number
  openRisks?: number
  docsSigned?: number
  docsTotal?: number
}

export type SprintStatus = 'planned' | 'active' | 'completed'
export const SPRINT_STATUSES: { key: SprintStatus; label: string; tone: 'neutral' | 'accent' | 'success' }[] = [
  { key: 'planned', label: 'Planned', tone: 'neutral' },
  { key: 'active', label: 'Active', tone: 'accent' },
  { key: 'completed', label: 'Completed', tone: 'success' },
]

export interface Sprint {
  id: string
  projectId: string
  name: string
  goal: string | null
  startDate: string | null
  endDate: string | null
  status: SprintStatus
  capacity: number
  completedPoints: number
  createdAt: number
  updatedAt: number
  itemCount?: number
  donePoints?: number
  committedPoints?: number
}

export type ItemType = 'epic' | 'story' | 'task' | 'bug'
export const ITEM_TYPES: { key: ItemType; label: string }[] = [
  { key: 'epic', label: 'Epic' },
  { key: 'story', label: 'Story' },
  { key: 'task', label: 'Task' },
  { key: 'bug', label: 'Bug' },
]

export type ItemStatus = 'backlog' | 'ready' | 'in_progress' | 'review' | 'done'
export const ITEM_STATUSES: { key: ItemStatus; label: string; tone: 'neutral' | 'info' | 'accent' | 'warning' | 'success' }[] = [
  { key: 'backlog', label: 'Backlog', tone: 'neutral' },
  { key: 'ready', label: 'Ready', tone: 'info' },
  { key: 'in_progress', label: 'In progress', tone: 'accent' },
  { key: 'review', label: 'In review', tone: 'warning' },
  { key: 'done', label: 'Done', tone: 'success' },
]

export type Priority = 'must' | 'should' | 'could' | 'wont'
export const PRIORITIES: { key: Priority; label: string }[] = [
  { key: 'must', label: 'Must' },
  { key: 'should', label: 'Should' },
  { key: 'could', label: 'Could' },
  { key: 'wont', label: "Won't" },
]

export interface WorkItem {
  id: string
  projectId: string
  projectName?: string | null
  projectCode?: string | null
  sprintId: string | null
  sprintName?: string | null
  type: ItemType
  title: string
  description: string | null
  acceptance: string | null
  priority: Priority
  points: number
  status: ItemStatus
  assignee: string | null
  position: number
  createdAt: number
  updatedAt: number
}

export type DocumentStatus = 'draft' | 'in_review' | 'approved' | 'signed'
export const DOCUMENT_STATUSES: { key: DocumentStatus; label: string; tone: 'neutral' | 'warning' | 'info' | 'success' }[] = [
  { key: 'draft', label: 'Draft', tone: 'neutral' },
  { key: 'in_review', label: 'In review', tone: 'warning' },
  { key: 'approved', label: 'Approved', tone: 'info' },
  { key: 'signed', label: 'Signed off', tone: 'success' },
]

export interface ProjectDocument {
  id: string
  projectId: string
  projectName?: string | null
  phase: ProjectPhase
  kind: string
  title: string
  status: DocumentStatus
  owner: string | null
  body: string
  signedOffAt: number | null
  createdAt: number
  updatedAt: number
}

export type RiskKind = 'risk' | 'issue'
export type RiskStatus = 'open' | 'mitigating' | 'closed'

export interface Risk {
  id: string
  projectId: string
  projectName?: string | null
  title: string
  kind: RiskKind
  likelihood: number
  impact: number
  status: RiskStatus
  owner: string | null
  mitigation: string | null
  createdAt: number
  updatedAt: number
}

export type MeetingKind = 'kickoff' | 'standup' | 'planning' | 'review' | 'retro' | 'status' | 'steering'
export const MEETING_KINDS: { key: MeetingKind; label: string }[] = [
  { key: 'kickoff', label: 'Kickoff' },
  { key: 'standup', label: 'Daily stand-up' },
  { key: 'planning', label: 'Sprint planning' },
  { key: 'review', label: 'Sprint review' },
  { key: 'retro', label: 'Retrospective' },
  { key: 'status', label: 'Status meeting' },
  { key: 'steering', label: 'Steering committee' },
]

export interface Meeting {
  id: string
  projectId: string
  projectName?: string | null
  kind: MeetingKind
  title: string
  heldAt: number
  attendees: string | null
  notes: string | null
  createdAt: number
  updatedAt: number
}

export interface Attachment {
  id: string
  name: string
  size: number
  mime: string
  projectId: string | null
  documentId: string | null
  createdAt: number
}

// AI document import review payloads. The server bounds every field and drops
// duplicates before returning this to the browser.
export type AiConfidence = 'high' | 'medium' | 'low'

export interface AiImportItem {
  type: ItemType
  title: string
  description: string
  acceptance: string
  priority: Priority
  points: number
  source: string
  confidence: AiConfidence
}

export interface AiImportRisk {
  title: string
  kind: RiskKind
  likelihood: number
  impact: number
  mitigation: string
  source: string
  confidence: AiConfidence
}

export interface AiImportResult {
  summary: string
  items: AiImportItem[]
  risks: AiImportRisk[]
}

export interface AiImportApplyResult {
  itemsAdded: number
  risksAdded: number
  duplicatesSkipped: number
}

export interface AiDecision {
  decision: string
  context: string
  owner: string
  source: string
  confidence: AiConfidence
}

export interface AiFollowUpResult {
  summary: string
  items: AiImportItem[]
  risks: AiImportRisk[]
  decisions: AiDecision[]
}

export interface AiFollowUpApplyResult {
  itemsAdded: number
  risksAdded: number
  decisionsAdded: number
  duplicatesSkipped: number
  decisionsSkipped: number
  decisionIssue: string | null
  documentId: string | null
}

export interface AiDocumentDraft {
  body: string
  kind: string
  title: string
  existing: { id: string; status: DocumentStatus } | null
}

export interface Me {
  user: { sub: string; name?: string; email?: string; picture?: string; passwordResetRequired: boolean; totpEnabled: boolean }
  workspace: { name: string; seededAt: number | null }
  membership: { role: MemberRole; clientId: string | null; clientName: string | null }
  capabilities: { database: boolean; files: boolean; auth: 'password'; email: boolean; ai: boolean }
  branding: { tagline: string | null; logoUrl: string | null }
  /** Document kinds a phase cannot close without, as an admin configured them. */
  gateDocuments: string[]
  unreadMessages: number
}

export interface NotificationItem {
  id: string
  kind: 'signoff' | 'renewal' | 'invoice'
  title: string
  detail: string
  to: string
  at: number
}

export interface Overview {
  kpis: {
    activeProjects: number
    atRisk: number
    budgetTotal: number
    budgetSpent: number
    openItems: number
    doneThisSprint: number
    pendingSignoff: number
    openRisks: number
  }
  recurring: {
    /** Normalised monthly value of every active support and renewal agreement. */
    mrr: number
    arr: number
    activeSupport: number
    activeRenewals: number
    dueSoon: number
    revenue: { label: string; value: number }[]
  }
  phases: { phase: ProjectPhase; count: number }[]
  velocity: { label: string; value: number }[]
  budgetByProject: { id: string; name: string; currency: string; budget: number; spent: number; health: ProjectHealth }[]
  attention: Project[]
  milestones: { id: string; label: string; detail: string; projectId: string; projectName: string; date: string }[]
  recentDocs: ProjectDocument[]
  risks: Risk[]
}

export interface SearchResults {
  projects: { id: string; name: string; code: string; phase: ProjectPhase }[]
  clients: { id: string; name: string; industry: string | null; hue: number }[]
  documents: { id: string; projectId: string; title: string; status: DocumentStatus; kind: string }[]
  items: { id: string; projectId: string; title: string; status: ItemStatus; type: ItemType }[]
}

export const riskScore = (risk: Pick<Risk, 'likelihood' | 'impact'>) => risk.likelihood * risk.impact

// Workspace membership and the client portal

export type MemberRole = 'owner' | 'admin' | 'delivery' | 'client'
export const MEMBER_ROLES: { key: MemberRole; label: string; hint: string }[] = [
  { key: 'owner', label: 'Owner', hint: 'Full control, including deleting the portfolio.' },
  { key: 'admin', label: 'Admin', hint: 'Manages the workspace, members and every engagement.' },
  { key: 'delivery', label: 'Delivery', hint: 'Runs projects, backlog, documents and risks.' },
  { key: 'client', label: 'Client', hint: 'Read-only portal for one client, and can sign off documents.' },
]

export interface Member {
  id: string
  name: string | null
  email: string
  role: MemberRole
  status: 'invited' | 'active' | 'revoked'
  clientId: string | null
  clientName?: string | null
  lastSeenAt: number | null
  createdAt: number
}

export interface ActivityEntry {
  id: string
  actorName: string | null
  actorEmail: string | null
  actorRole: MemberRole
  action: string
  entity: string
  entityId: string | null
  projectId: string | null
  summary: string
  createdAt: number
}

export interface PortalMilestone {
  id: string
  label: string
  detail: string
  projectId: string
  projectName: string
  date: string
}

export interface PortalOverview {
  client: { id: string; name: string; industry: string | null; hue: number }
  projects: Project[]
  documents: ProjectDocument[]
  risks: Risk[]
  milestones: PortalMilestone[]
  /** The client's own support and renewal agreements, with the next renewal. */
  services: ServiceAgreement[]
  kpis: {
    activeProjects: number
    awaitingSignoff: number
    signedDocuments: number
    openRisks: number
    recurringMonthly: number
    renewalsDue: number
  }
}

export interface PortalProject {
  project: Project
  sprints: Sprint[]
  documents: ProjectDocument[]
  items: WorkItem[]
  risks: Risk[]
  meetings: Meeting[]
  attachments?: Attachment[]
}

// Conversations: client chat and the support ticket queue. A thread belongs to
// one client and, optionally, one of that client's projects.

export type ThreadKind = 'chat' | 'ticket'
export type ThreadStatus = 'open' | 'closed'
export type ThreadPriority = 'low' | 'normal' | 'high'

export const THREAD_KINDS: { key: ThreadKind; label: string; hint: string }[] = [
  { key: 'chat', label: 'Conversation', hint: 'An open chat between the team and the client.' },
  { key: 'ticket', label: 'Support ticket', hint: 'A request that stays open until the team closes it.' },
]

export interface ThreadSummary {
  id: string
  clientId: string
  clientName?: string | null
  projectId: string | null
  projectName?: string | null
  kind: ThreadKind
  subject: string
  status: ThreadStatus
  priority: ThreadPriority
  createdByRole: MemberRole
  unread: number
  messageCount: number
  lastMessage: string | null
  lastMessageRole: MemberRole | null
  lastMessageAt: number
  createdAt: number
}

export interface ThreadMessage {
  id: string
  threadId: string
  authorName: string | null
  authorRole: MemberRole
  body: string
  createdAt: number
}

export interface ThreadDetail {
  thread: ThreadSummary
  messages: ThreadMessage[]
}

export interface EmailSettingsView {
  configured: boolean
  source: 'environment' | 'saved' | 'none'
  host: string
  port: number
  from: string
  user: string
  hasPassword: boolean
  secure: 'on' | 'starttls' | 'off'
}

// Billing and payments. Amounts are always integer minor units (pesewas) and
// the workspace bills in Ghana cedis.

export const INVOICE_CURRENCY = 'GHS'

// Paystack settles in the currency's subunit, so a GH₵ invoice is charged in
// pesewas, which is exactly the cents value stored on the invoice.
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled'

export interface Invoice {
  id: string
  invoiceNumber: string
  projectId: string | null
  projectName: string
  clientName: string
  currency: string
  status: InvoiceStatus
  issueDate: string
  dueDate: string | null
  taxRateBps: number
  subtotalCents: number
  taxCents: number
  totalCents: number
  notes: string | null
  paidAt: number | null
  paymentReference: string | null
  /** Last reminder email sent for an overdue invoice. */
  lastRemindedAt?: number | null
  createdAt: number
}

export interface PaymentSettingsView {
  configured: boolean
  source: 'environment' | 'saved' | 'none'
  provider: 'paystack'
  currency: typeof INVOICE_CURRENCY
  publicKey: string
  hasSecret: boolean
  testMode: boolean
}

// Support and renewals. These are not projects: a maintenance retainer or a
// domain renewal is an ongoing commitment billed on its own cycle, so it lives
// in the services register rather than the delivery portfolio.

export type ServiceKind = 'support' | 'renewal' | 'marketing' | 'maintenance'
export const SERVICE_KINDS: { key: ServiceKind; label: string }[] = [
  { key: 'marketing', label: 'Marketing retainer' },
  { key: 'maintenance', label: 'Maintenance plan' },
  { key: 'support', label: 'Support retainer' },
  { key: 'renewal', label: 'Service renewal' },
]

export type ServiceCycle = 'monthly' | 'quarterly' | 'yearly'
export const SERVICE_CYCLES: { key: ServiceCycle; label: string; months: number }[] = [
  { key: 'monthly', label: 'Monthly', months: 1 },
  { key: 'quarterly', label: 'Quarterly', months: 3 },
  { key: 'yearly', label: 'Yearly', months: 12 },
]

export type ServiceStatus = 'active' | 'paused' | 'cancelled'
export const SERVICE_STATUSES: { key: ServiceStatus; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'paused', label: 'Paused' },
  { key: 'cancelled', label: 'Cancelled' },
]

export interface ServiceAgreement {
  id: string
  clientId: string | null
  clientName: string | null
  kind: ServiceKind
  name: string
  provider: string | null
  amountCents: number
  currency: string
  cycle: ServiceCycle
  startDate: string | null
  nextRenewal: string | null
  status: ServiceStatus
  autoRenew: boolean
  notes: string | null
  /** The amount normalised to a monthly figure, for the recurring-value total. */
  monthlyCents: number
  /** Paystack plan code once the client has been invited to auto-charge. */
  planCode?: string | null
  /** Paystack subscription code created when the client activates auto-charge. */
  subscriptionCode?: string | null
  /** The work promised under this agreement, delivered each cycle. */
  deliverables?: ServiceDeliverable[]
  createdAt: number
  updatedAt: number
}

export type DeliverableCategory = 'campaign' | 'content' | 'maintenance' | 'reporting'
export const DELIVERABLE_CATEGORIES: { key: DeliverableCategory; label: string }[] = [
  { key: 'campaign', label: 'Campaign' },
  { key: 'content', label: 'Content' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'reporting', label: 'Reporting' },
]

export type DeliverableStatus = 'planned' | 'in_progress' | 'done'
export const DELIVERABLE_STATUSES: { key: DeliverableStatus; label: string }[] = [
  { key: 'planned', label: 'Planned' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
]

export interface ServiceDeliverable {
  id: string
  serviceId: string
  category: DeliverableCategory
  title: string
  status: DeliverableStatus
  dueDate: string | null
  completedAt: number | null
  createdAt: number
  updatedAt: number
}

export type TimeEntryStatus = 'draft' | 'submitted' | 'approved' | 'rejected'
export const TIME_ENTRY_STATUSES: { key: TimeEntryStatus; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'submitted', label: 'Awaiting approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
]

export interface MoneyReportProject {
  id: string
  name: string
  clientName: string | null
  currency: string
  budgetCents: number
  spentCents: number
  billedCents: number
  collectedCents: number
  costCents: number
  billableMinutes: number
  marginCents: number
  marginPercent: number | null
  effectiveRateCents: number | null
}

export interface MoneyReportPerson {
  accountSub: string
  name: string
  currency: string
  billableMinutes: number
  billableCents: number
  nonBillableMinutes: number
  billableShare: number | null
}

export interface MoneyReportAging {
  currency: string
  currentCents: number
  due30Cents: number
  due60Cents: number
  due90Cents: number
  olderCents: number
  outstandingCents: number
  overdueCount: number
}

export interface MoneyReport {
  projects: MoneyReportProject[]
  people: MoneyReportPerson[]
  aging: MoneyReportAging[]
}
