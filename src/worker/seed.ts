import { DOC_KINDS, PROJECT_PHASES, type Priority, type ProjectPhase, type SprintStatus } from '../shared/types'
import { hueFor, id } from './db'
import type { Database, DatabaseStatement } from './env'
import { SAMPLE_BODIES, documentTemplate } from './docs'

const DAY = 86_400_000

// Grouped once so the seed loop can walk the catalog phase by phase.
const DOCS_BY_PHASE = PROJECT_PHASES.map((phase) => DOC_KINDS.filter((kind) => kind.phase === phase.key))

const clientSeeds = [
  {
    key: 'meridian',
    name: 'Meridian Bank',
    industry: 'Financial services',
    website: 'meridian.bank',
    location: 'London, UK',
    contact: 'Charlotte Ng',
    email: 'charlotte.ng@meridian.bank',
    status: 'active',
  },
  {
    key: 'lumen',
    name: 'Lumen Health',
    industry: 'Healthcare',
    website: 'lumenhealth.co',
    location: 'Boston, US',
    contact: 'Sofia Marin',
    email: 'sofia.marin@lumenhealth.co',
    status: 'active',
  },
  {
    key: 'orbital',
    name: 'Orbital Energy',
    industry: 'Energy',
    website: 'orbital.energy',
    location: 'Houston, US',
    contact: 'Omar Haddad',
    email: 'omar.haddad@orbital.energy',
    status: 'active',
  },
  {
    key: 'halcyon',
    name: 'Halcyon Studio',
    industry: 'Design',
    website: 'halcyon.studio',
    location: 'Lisbon, PT',
    contact: 'Inês Carvalho',
    email: 'ines@halcyon.studio',
    status: 'active',
  },
  {
    key: 'vertex',
    name: 'Vertex Labs',
    industry: 'Software',
    website: 'vertexlabs.io',
    location: 'Berlin, DE',
    contact: 'Lena Fischer',
    email: 'lena.fischer@vertexlabs.io',
    status: 'active',
  },
  {
    key: 'northwind',
    name: 'Northwind Traders',
    industry: 'Logistics',
    website: 'northwind.com',
    location: 'Seattle, US',
    contact: 'Maya Chen',
    email: 'maya.chen@northwind.com',
    status: 'active',
  },
  {
    key: 'fathom',
    name: 'Fathom Analytics',
    industry: 'Data',
    website: 'fathom.dev',
    location: 'Toronto, CA',
    contact: 'Priya Natarajan',
    email: 'priya@fathom.dev',
    status: 'past',
  },
] as const

interface ProjectSeed {
  key: string
  client: string
  name: string
  code: string
  phase: ProjectPhase
  status: 'proposal' | 'active' | 'on_hold' | 'closed'
  model: 'time_materials' | 'fixed_sprint' | 'fixed_release' | 'fixed_scope'
  health: 'green' | 'amber' | 'red'
  budget: number
  spent: number
  start: number
  target: number
  owner: string
  lead: string
  summary: string
}

const projectSeeds: ProjectSeed[] = [
  {
    key: 'mer',
    client: 'meridian',
    name: 'Meridian Banking Workspace',
    code: 'MER',
    phase: 'execution',
    status: 'active',
    model: 'time_materials',
    health: 'amber',
    budget: 480_000,
    spent: 312_000,
    start: -120,
    target: 90,
    owner: 'Charlotte Ng',
    lead: 'Priya Natarajan',
    summary: 'A shared workspace for branch operations: accounts, statements and approvals on one identity provider.',
  },
  {
    key: 'lum',
    client: 'lumen',
    name: 'Lumen Patient Portal',
    code: 'LUM',
    phase: 'release',
    status: 'active',
    model: 'fixed_release',
    health: 'green',
    budget: 320_000,
    spent: 288_000,
    start: -210,
    target: 14,
    owner: 'Sofia Marin',
    lead: 'Daniel Okafor',
    summary: 'Patient-facing portal for appointments, prescriptions and lab results, going live this month.',
  },
  {
    key: 'orb',
    client: 'orbital',
    name: 'Orbital Field Operations App',
    code: 'ORB',
    phase: 'planning',
    status: 'active',
    model: 'fixed_sprint',
    health: 'green',
    budget: 260_000,
    spent: 74_000,
    start: -45,
    target: 200,
    owner: 'Omar Haddad',
    lead: 'Marcus Hall',
    summary: 'Offline-first inspection app for field crews, with photo capture and nightly sync.',
  },
  {
    key: 'hal',
    client: 'halcyon',
    name: 'Halcyon Design System',
    code: 'HAL',
    phase: 'initiation',
    status: 'active',
    model: 'time_materials',
    health: 'green',
    budget: 90_000,
    spent: 18_000,
    start: -20,
    target: 120,
    owner: 'Inês Carvalho',
    lead: 'Grace Whitfield',
    summary: 'One component library and design language shared by four product teams.',
  },
  {
    key: 'vrt',
    client: 'vertex',
    name: 'Vertex Platform Modernisation',
    code: 'VRT',
    phase: 'pre_engagement',
    status: 'proposal',
    model: 'fixed_scope',
    health: 'green',
    budget: 150_000,
    spent: 0,
    start: -10,
    target: 240,
    owner: 'Lena Fischer',
    lead: 'Priya Natarajan',
    summary: 'Proposal to move a 40-service monolith to a managed platform. Contracting in progress.',
  },
  {
    key: 'nwd',
    client: 'northwind',
    name: 'Northwind Ops Dashboard',
    code: 'NWD',
    phase: 'governance',
    status: 'active',
    model: 'time_materials',
    health: 'amber',
    budget: 120_000,
    spent: 96_000,
    start: -300,
    target: 180,
    owner: 'Maya Chen',
    lead: 'Daniel Okafor',
    summary: 'Steady-state reporting product under a support retainer: small enhancements and weekly status.',
  },
  {
    key: 'fth',
    client: 'fathom',
    name: 'Fathom Data Pipeline',
    code: 'FTH',
    phase: 'closure',
    status: 'closed',
    model: 'fixed_scope',
    health: 'green',
    budget: 180_000,
    spent: 176_000,
    start: -420,
    target: -30,
    owner: 'Priya Natarajan',
    lead: 'Marcus Hall',
    summary: 'Ingestion and transformation pipeline delivered; handover complete, support arrangement signed.',
  },
]

const sprintSeeds: Array<{
  project: string
  name: string
  goal: string
  start: number
  end: number
  status: SprintStatus
  capacity: number
  completed: number
}> = [
  { project: 'mer', name: 'Sprint 18', goal: 'Bank-wide sign-in and a transaction list staff can trust.', start: -42, end: -29, status: 'completed', capacity: 46, completed: 42 },
  { project: 'mer', name: 'Sprint 19', goal: 'Accounts, balances and beneficiaries usable in the branch pilot.', start: -28, end: -15, status: 'completed', capacity: 46, completed: 45 },
  { project: 'mer', name: 'Sprint 20', goal: 'Statements self-service and permission audit trail.', start: -7, end: 7, status: 'active', capacity: 46, completed: 0 },
  { project: 'lum', name: 'Sprint 7', goal: 'Patients can sign in and request refills without calling.', start: -28, end: -15, status: 'completed', capacity: 40, completed: 38 },
  { project: 'lum', name: 'Sprint 8', goal: 'Rescheduling and lab results ready for UAT.', start: -7, end: 7, status: 'active', capacity: 40, completed: 0 },
  { project: 'orb', name: 'Sprint 1', goal: 'Offline inspection form proven on two device types.', start: 7, end: 21, status: 'planned', capacity: 36, completed: 0 },
  { project: 'nwd', name: 'Sprint 31', goal: 'Weekly usage report in production.', start: -7, end: 7, status: 'active', capacity: 18, completed: 0 },
  { project: 'nwd', name: 'Sprint 32', goal: 'Carrier filter and driver export.', start: 8, end: 22, status: 'planned', capacity: 18, completed: 0 },
  { project: 'fth', name: 'Sprint 24', goal: 'Retire the legacy ingestion job and close out.', start: -60, end: -47, status: 'completed', capacity: 34, completed: 34 },
]

const itemSeeds: Array<{
  project: string
  sprint?: string
  type: 'epic' | 'story' | 'task' | 'bug'
  title: string
  priority: Priority
  points: number
  status: 'backlog' | 'ready' | 'in_progress' | 'review' | 'done'
  assignee: string
  acceptance?: string
}> = [
  // Meridian — Sprint 18 (done)
  { project: 'mer', sprint: 'Sprint 18', type: 'story', title: 'Sign in through the bank identity provider', priority: 'must', points: 13, status: 'done', assignee: 'Priya Natarajan', acceptance: 'Staff sign in with their existing bank credentials and land on the workspace.' },
  { project: 'mer', sprint: 'Sprint 18', type: 'story', title: 'Transaction list with filters', priority: 'must', points: 13, status: 'done', assignee: 'Daniel Okafor', acceptance: 'Filter by date, amount and branch; results stay under 400ms for 50k rows.' },
  { project: 'mer', sprint: 'Sprint 18', type: 'task', title: 'Design tokens and component library', priority: 'should', points: 8, status: 'done', assignee: 'Grace Whitfield' },
  // Meridian — Sprint 19 (done)
  { project: 'mer', sprint: 'Sprint 19', type: 'story', title: 'Account overview with balances', priority: 'must', points: 8, status: 'done', assignee: 'Daniel Okafor' },
  { project: 'mer', sprint: 'Sprint 19', type: 'story', title: 'Beneficiary management', priority: 'must', points: 13, status: 'done', assignee: 'Priya Natarajan' },
  { project: 'mer', sprint: 'Sprint 19', type: 'story', title: 'Statement download', priority: 'should', points: 8, status: 'done', assignee: 'Tom Reyes' },
  { project: 'mer', sprint: 'Sprint 19', type: 'task', title: 'Session timeout and re-authentication', priority: 'must', points: 3, status: 'done', assignee: 'Marcus Hall' },
  { project: 'mer', sprint: 'Sprint 19', type: 'task', title: 'Accessibility pass on the transfer flow', priority: 'should', points: 5, status: 'done', assignee: 'Grace Whitfield' },
  // Meridian — Sprint 20 (active)
  { project: 'mer', sprint: 'Sprint 20', type: 'story', title: 'Link customer accounts to the shared identity provider', priority: 'must', points: 8, status: 'in_progress', assignee: 'Daniel Okafor', acceptance: 'Existing customer records match to one identity without duplication.' },
  { project: 'mer', sprint: 'Sprint 20', type: 'story', title: 'Bulk statement export as CSV and PDF', priority: 'should', points: 5, status: 'ready', assignee: 'Tom Reyes' },
  { project: 'mer', sprint: 'Sprint 20', type: 'bug', title: 'Duplicate transactions appear when a retry succeeds', priority: 'must', points: 3, status: 'review', assignee: 'Marcus Hall' },
  { project: 'mer', sprint: 'Sprint 20', type: 'story', title: 'Audit log for permission changes', priority: 'should', points: 8, status: 'backlog', assignee: 'Priya Natarajan' },
  { project: 'mer', sprint: 'Sprint 20', type: 'task', title: 'Transaction search performance under load', priority: 'could', points: 3, status: 'ready', assignee: 'Marcus Hall' },
  // Meridian — backlog
  { project: 'mer', type: 'epic', title: 'Statements and exports', priority: 'should', points: 21, status: 'backlog', assignee: 'Charlotte Ng' },
  { project: 'mer', type: 'story', title: 'Scheduled statement delivery by email', priority: 'could', points: 8, status: 'backlog', assignee: 'Tom Reyes' },
  { project: 'mer', type: 'story', title: 'Role-based approval limits', priority: 'should', points: 13, status: 'backlog', assignee: 'Priya Natarajan' },

  // Lumen — Sprint 7 (done)
  { project: 'lum', sprint: 'Sprint 7', type: 'story', title: 'Patient sign-in with magic links', priority: 'must', points: 8, status: 'done', assignee: 'Daniel Okafor' },
  { project: 'lum', sprint: 'Sprint 7', type: 'story', title: 'Appointment history', priority: 'should', points: 5, status: 'done', assignee: 'Sofia Marin' },
  { project: 'lum', sprint: 'Sprint 7', type: 'story', title: 'Prescription refill request', priority: 'must', points: 13, status: 'done', assignee: 'Tom Reyes' },
  { project: 'lum', sprint: 'Sprint 7', type: 'task', title: 'Load test the appointment API', priority: 'should', points: 5, status: 'done', assignee: 'Marcus Hall' },
  // Lumen — Sprint 8 (active)
  { project: 'lum', sprint: 'Sprint 8', type: 'story', title: 'Reschedule appointments from the portal', priority: 'must', points: 8, status: 'in_progress', assignee: 'Daniel Okafor' },
  { project: 'lum', sprint: 'Sprint 8', type: 'story', title: 'Lab results PDF viewer', priority: 'should', points: 5, status: 'review', assignee: 'Tom Reyes' },
  { project: 'lum', sprint: 'Sprint 8', type: 'bug', title: 'Appointment reminders use the wrong timezone', priority: 'must', points: 2, status: 'in_progress', assignee: 'Marcus Hall' },
  { project: 'lum', sprint: 'Sprint 8', type: 'task', title: 'Close out the accessibility audit findings', priority: 'should', points: 5, status: 'ready', assignee: 'Grace Whitfield' },
  // Lumen — backlog
  { project: 'lum', type: 'story', title: 'Insurance card upload', priority: 'should', points: 8, status: 'backlog', assignee: 'Sofia Marin' },
  { project: 'lum', type: 'story', title: 'Multi-language portal', priority: 'could', points: 13, status: 'backlog', assignee: 'Grace Whitfield' },

  // Orbital
  { project: 'orb', type: 'epic', title: 'Field data capture', priority: 'must', points: 21, status: 'backlog', assignee: 'Omar Haddad' },
  { project: 'orb', sprint: 'Sprint 1', type: 'story', title: 'Offline-first inspection form', priority: 'must', points: 13, status: 'ready', assignee: 'Marcus Hall', acceptance: 'A full inspection can be completed with no signal and syncs later.' },
  { project: 'orb', sprint: 'Sprint 1', type: 'story', title: 'Sync conflict resolution rules', priority: 'must', points: 8, status: 'backlog', assignee: 'Priya Natarajan' },
  { project: 'orb', type: 'story', title: 'Photo capture with GPS tags', priority: 'should', points: 5, status: 'backlog', assignee: 'Daniel Okafor' },
  { project: 'orb', sprint: 'Sprint 1', type: 'task', title: 'Spike: device management options for rugged handsets', priority: 'should', points: 3, status: 'in_progress', assignee: 'Marcus Hall' },

  // Halcyon
  { project: 'hal', type: 'story', title: 'Audit current component usage across products', priority: 'must', points: 5, status: 'in_progress', assignee: 'Grace Whitfield' },
  { project: 'hal', type: 'task', title: 'Define the colour and type scale', priority: 'must', points: 3, status: 'ready', assignee: 'Inês Carvalho' },
  { project: 'hal', type: 'task', title: 'Publish Storybook to staging', priority: 'should', points: 2, status: 'backlog', assignee: 'Tom Reyes' },

  // Vertex
  { project: 'vrt', type: 'task', title: 'Discovery workshops with the platform team', priority: 'must', points: 5, status: 'in_progress', assignee: 'Lena Fischer' },
  { project: 'vrt', type: 'story', title: 'Draft target architecture options', priority: 'should', points: 8, status: 'backlog', assignee: 'Priya Natarajan' },
  { project: 'vrt', type: 'task', title: 'Estimate migration of the 40 services', priority: 'must', points: 8, status: 'backlog', assignee: 'Marcus Hall' },

  // Northwind
  { project: 'nwd', sprint: 'Sprint 31', type: 'story', title: 'Weekly usage report', priority: 'should', points: 5, status: 'in_progress', assignee: 'Daniel Okafor' },
  { project: 'nwd', sprint: 'Sprint 31', type: 'bug', title: 'Broken carrier filter on the shipment list', priority: 'must', points: 2, status: 'done', assignee: 'Tom Reyes' },
  { project: 'nwd', type: 'story', title: 'Driver contact export', priority: 'could', points: 3, status: 'backlog', assignee: 'Maya Chen' },

  // Fathom
  { project: 'fth', sprint: 'Sprint 24', type: 'task', title: 'Retire the legacy ingestion job', priority: 'must', points: 8, status: 'done', assignee: 'Marcus Hall' },
  { project: 'fth', sprint: 'Sprint 24', type: 'task', title: 'Archive documentation and credentials', priority: 'must', points: 5, status: 'done', assignee: 'Priya Natarajan' },
]

const riskSeeds: Array<{
  project: string
  title: string
  kind: 'risk' | 'issue'
  likelihood: number
  impact: number
  status: 'open' | 'mitigating' | 'closed'
  owner: string
  mitigation: string
}> = [
  {
    project: 'mer',
    title: 'Identity provider test accounts delayed by the client',
    kind: 'issue',
    likelihood: 4,
    impact: 4,
    status: 'mitigating',
    owner: 'Charlotte Ng',
    mitigation: 'Two shared sandbox accounts provided; full patch of test users promised before the review.',
  },
  {
    project: 'mer',
    title: 'Legacy statement service has no staging environment',
    kind: 'risk',
    likelihood: 3,
    impact: 4,
    status: 'open',
    owner: 'Marcus Hall',
    mitigation: 'Contract tests against a mocked service; raise a change request if a staging replica is needed.',
  },
  {
    project: 'mer',
    title: 'Branch-specific reporting creeping into scope',
    kind: 'risk',
    likelihood: 4,
    impact: 3,
    status: 'open',
    owner: 'Priya Natarajan',
    mitigation: 'Every request goes through the backlog; trade-offs are shown at the weekly status call.',
  },
  {
    project: 'lum',
    title: 'UAT participants not yet scheduled',
    kind: 'issue',
    likelihood: 4,
    impact: 4,
    status: 'open',
    owner: 'Sofia Marin',
    mitigation: 'UAT plan shared; clinic managers to confirm eight participants before go-live.',
  },
  {
    project: 'lum',
    title: 'Third-party lab API rate limits under peak load',
    kind: 'risk',
    likelihood: 3,
    impact: 3,
    status: 'mitigating',
    owner: 'Marcus Hall',
    mitigation: 'Results are cached for 15 minutes and the client is requesting a limit increase.',
  },
  {
    project: 'orb',
    title: 'Offline sync complexity underestimated',
    kind: 'risk',
    likelihood: 3,
    impact: 4,
    status: 'open',
    owner: 'Marcus Hall',
    mitigation: 'Conflict rules are being designed before the first sprint; spike scheduled for rugged devices.',
  },
  {
    project: 'nwd',
    title: 'Single developer knows the reporting jobs',
    kind: 'risk',
    likelihood: 4,
    impact: 4,
    status: 'open',
    owner: 'Daniel Okafor',
    mitigation: 'Pairing and runbook updates this sprint; second developer to own the next change.',
  },
  {
    project: 'vrt',
    title: 'Fixed scope covers 40 services with no documentation',
    kind: 'risk',
    likelihood: 4,
    impact: 4,
    status: 'open',
    owner: 'Lena Fischer',
    mitigation: 'Discovery estimates a sample of six services before a fixed price is offered.',
  },
  {
    project: 'fth',
    title: 'Archive retention period unconfirmed by the client',
    kind: 'issue',
    likelihood: 3,
    impact: 3,
    status: 'closed',
    owner: 'Priya Natarajan',
    mitigation: 'Confirmed at closure: seven-year retention, ownership handed to the client platform team.',
  },
]

const meetingSeeds: Array<{
  project: string
  kind: 'kickoff' | 'standup' | 'planning' | 'review' | 'retro' | 'status' | 'steering'
  title: string
  daysAgo: number
  attendees: string
  notes: string
}> = [
  {
    project: 'mer',
    kind: 'review',
    title: 'Sprint 19 review',
    daysAgo: 15,
    attendees: 'Charlotte Ng, Priya Natarajan, Daniel Okafor, Tom Reyes',
    notes: 'Beneficiaries accepted after the demo. Client asked for bulk statement export to replace the manual branch workaround — added to Sprint 20.',
  },
  {
    project: 'mer',
    kind: 'retro',
    title: 'Sprint 19 retrospective',
    daysAgo: 14,
    attendees: 'Delivery team',
    notes: 'Feedback arrived early enough to change the sprint. Actions: refinement two days before planning; staging health check after deployments.',
  },
  {
    project: 'mer',
    kind: 'status',
    title: 'Weekly status call',
    daysAgo: 3,
    attendees: 'Charlotte Ng, Priya Natarajan',
    notes: 'Budget at 65% with two sprints left. Identity provider test accounts are the only blocker; escalation agreed for Friday.',
  },
  {
    project: 'mer',
    kind: 'planning',
    title: 'Sprint 20 planning',
    daysAgo: 8,
    attendees: 'Delivery team, Charlotte Ng',
    notes: 'Committed statements, audit log and the retry bug. Capacity 46 points, one day reserved for the pilot.',
  },
  {
    project: 'lum',
    kind: 'review',
    title: 'UAT walkthrough with clinic managers',
    daysAgo: 5,
    attendees: 'Sofia Marin, Daniel Okafor, clinic managers',
    notes: 'Rescheduling demoed with two personas. Two copy changes requested; no functional gaps found.',
  },
  {
    project: 'lum',
    kind: 'status',
    title: 'Release readiness',
    daysAgo: 2,
    attendees: 'Sofia Marin, Daniel Okafor, Marcus Hall',
    notes: 'UAT sign-off is the remaining gate. Rollback plan reviewed; hypercare staffing agreed for the first week.',
  },
  {
    project: 'orb',
    kind: 'kickoff',
    title: 'Project kickoff',
    daysAgo: 40,
    attendees: 'Omar Haddad, Marcus Hall, Grace Whitfield, field crew leads',
    notes: 'Vision agreed: every inspection completed offline in one visit. Backlog started from the field shadowing notes.',
  },
  {
    project: 'hal',
    kind: 'kickoff',
    title: 'Design system kickoff',
    daysAgo: 18,
    attendees: 'Inês Carvalho, Grace Whitfield, product leads',
    notes: 'Four products in scope. Agreed to audit usage before defining any tokens.',
  },
  {
    project: 'nwd',
    kind: 'steering',
    title: 'Quarterly steering committee',
    daysAgo: 6,
    attendees: 'Maya Chen, Daniel Okafor, finance',
    notes: 'Retainer renewed for two quarters. Usage report and driver export prioritised over the mobile refresh.',
  },
  {
    project: 'fth',
    kind: 'retro',
    title: 'Closure retrospective',
    daysAgo: 25,
    attendees: 'Priya Natarajan, Marcus Hall, client data team',
    notes: 'Handover completed with no open defects. Lesson: budget more time for retention and access policies at handover.',
  },
]

export async function seedWorkspace(db: Database, owner: string) {
  const t = Date.now()
  const statements: DatabaseStatement[] = []
  const clientIds = new Map<string, string>()
  const projectIds = new Map<string, string>()
  const sprintIds = new Map<string, string>()

  for (const [index, client] of clientSeeds.entries()) {
    const clientId = id()
    clientIds.set(client.key, clientId)
    statements.push(
      db
        .prepare(
          `INSERT INTO clients (id, owner_sub, name, industry, website, location, primary_contact, email, status, hue, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          clientId,
          owner,
          client.name,
          client.industry,
          client.website,
          client.location,
          client.contact,
          client.email,
          client.status,
          hueFor(client.name),
          t - (200 - index * 10) * DAY,
          t - index * DAY,
        ),
    )
  }

  for (const [index, project] of projectSeeds.entries()) {
    const projectId = id()
    projectIds.set(project.key, projectId)
    statements.push(
      db
        .prepare(
          `INSERT INTO projects (id, owner_sub, client_id, name, code, phase, status, commercial_model, health, budget, spent, start_date, target_date, product_owner, delivery_lead, summary, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          projectId,
          owner,
          clientIds.get(project.client) ?? null,
          project.name,
          project.code,
          project.phase,
          project.status,
          project.model,
          project.health,
          project.budget,
          project.spent,
          new Date(t + project.start * DAY).toISOString().slice(0, 10),
          new Date(t + project.target * DAY).toISOString().slice(0, 10),
          project.owner,
          project.lead,
          project.summary,
          t + project.start * DAY,
          t - index * DAY,
        ),
    )
  }

  for (const sprint of sprintSeeds) {
    const sprintId = id()
    const projectId = projectIds.get(sprint.project)
    if (!projectId) continue
    sprintIds.set(`${sprint.project}:${sprint.name}`, sprintId)
    statements.push(
      db
        .prepare(
          `INSERT INTO sprints (id, owner_sub, project_id, name, goal, start_date, end_date, status, capacity, completed_points, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          sprintId,
          owner,
          projectId,
          sprint.name,
          sprint.goal,
          new Date(t + sprint.start * DAY).toISOString().slice(0, 10),
          new Date(t + sprint.end * DAY).toISOString().slice(0, 10),
          sprint.status,
          sprint.capacity,
          sprint.completed,
          t + sprint.start * DAY,
          t + sprint.end * DAY,
        ),
    )
  }

  itemSeeds.forEach((item, index) => {
    const projectId = projectIds.get(item.project)
    if (!projectId) return
    statements.push(
      db
        .prepare(
          `INSERT INTO items (id, owner_sub, project_id, sprint_id, type, title, description, acceptance, priority, points, status, assignee, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          projectId,
          item.sprint ? (sprintIds.get(`${item.project}:${item.sprint}`) ?? null) : null,
          item.type,
          item.title,
          null,
          item.acceptance ?? null,
          item.priority,
          item.points,
          item.status,
          item.assignee,
          index,
          t - (60 - index) * DAY,
          t - (index % 5) * DAY,
        ),
    )
  })

  // Documents: every phase the project has reached is populated, phases ahead
  // stay empty so the checklist shows what is still to come.
  for (const project of projectSeeds) {
    const projectId = projectIds.get(project.key)
    if (!projectId) continue
    const clientName = clientSeeds.find((c) => c.key === project.client)?.name ?? ''
    const reached = PROJECT_PHASES.findIndex((p) => p.key === project.phase)
    DOCS_BY_PHASE.forEach((kinds, phaseIndex) => {
      if (phaseIndex > reached) return
      for (const kind of kinds) {
        const past = phaseIndex < reached
        const status = past
          ? kind.gate
            ? 'signed'
            : 'approved'
          : kind.gate
            ? 'in_review'
            : phaseIndex === reached && kind.key.endsWith('report')
              ? 'in_review'
              : 'draft'
        const sample = SAMPLE_BODIES[kind.key]
        const body = sample ? sample(project.name, clientName) : documentTemplate(kind.key, { name: project.name, clientName, code: project.code })
        statements.push(
          db
            .prepare(
              `INSERT INTO documents (id, owner_sub, project_id, phase, kind, title, status, owner, body, signed_off_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              id(),
              owner,
              projectId,
              kind.phase,
              kind.key,
              kind.label,
              status,
              project.lead,
              body,
              status === 'signed' ? t - (30 - phaseIndex * 2) * DAY : null,
              t + project.start * DAY,
              t - (phaseIndex + 1) * DAY,
            ),
        )
      }
    })
  }

  for (const risk of riskSeeds) {
    const projectId = projectIds.get(risk.project)
    if (!projectId) return
    statements.push(
      db
        .prepare(
          `INSERT INTO risks (id, owner_sub, project_id, title, kind, likelihood, impact, status, owner, mitigation, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          projectId,
          risk.title,
          risk.kind,
          risk.likelihood,
          risk.impact,
          risk.status,
          risk.owner,
          risk.mitigation,
          t - 20 * DAY,
          t - 2 * DAY,
        ),
    )
  }

  for (const meeting of meetingSeeds) {
    const projectId = projectIds.get(meeting.project)
    if (!projectId) return
    statements.push(
      db
        .prepare(
          `INSERT INTO meetings (id, owner_sub, project_id, kind, title, held_at, attendees, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id(),
          owner,
          projectId,
          meeting.kind,
          meeting.title,
          t - meeting.daysAgo * DAY,
          meeting.attendees,
          meeting.notes,
          t - meeting.daysAgo * DAY,
          t - meeting.daysAgo * DAY,
        ),
    )
  }

  statements.push(db.prepare(`UPDATE workspaces SET seeded_at = ? WHERE owner_sub = ?`).bind(t, owner))
  // Batch writes to keep seed operations bounded.
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
}

export async function clearWorkspace(db: Database, owner: string) {
  await db.batch([
    ...['attachments', 'meetings', 'risks', 'documents', 'items', 'sprints', 'projects', 'clients', 'audit'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE owner_sub = ?`).bind(owner),
    ),
    // Team access survives clearing the portfolio, but client links point at a
    // client that no longer exists, so they are unlinked for reassignment.
    db.prepare(`UPDATE members SET client_id = NULL WHERE owner_sub = ? AND role = 'client'`).bind(owner),
  ])
  await db.prepare(`UPDATE workspaces SET seeded_at = NULL WHERE owner_sub = ?`).bind(owner).run()
}
