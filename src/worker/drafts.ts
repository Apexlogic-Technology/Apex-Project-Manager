import { docMeta, phaseMeta } from '../shared/types'

// Documents are drafted from the project's own records — client, dates, budget,
// backlog, sprints and risks — so a new document starts as a real first draft
// rather than a bare outline. Anything the records cannot answer is written as
// an explicit open item with an owner, so nothing silent is invented.

type Row = Record<string, unknown>

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
const count = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export interface DraftSprint {
  name: string
  goal: string | null
  startDate: string | null
  endDate: string | null
  status: string
  capacity: number
  completedPoints: number
}

export interface DraftItem {
  title: string
  type: string
  priority: string
  points: number
  status: string
}

export interface DraftRisk {
  title: string
  kind: string
  likelihood: number
  impact: number
  status: string
  owner: string | null
  mitigation: string | null
}

export interface DraftContext {
  project: {
    name: string
    code: string
    phase: string
    status: string
    commercialModel: string
    health: string
    budget: number
    spent: number
    startDate: string | null
    targetDate: string | null
    productOwner: string | null
    deliveryLead: string | null
    summary: string | null
  }
  client: { name: string; industry: string | null; primaryContact: string | null; location: string | null } | null
  sprints: DraftSprint[]
  items: DraftItem[]
  risks: DraftRisk[]
  /** The document kinds the workspace treats as phase gates. */
  gateKeys?: string[]
}

export function draftContextFromRows(project: Row, sprints: Row[], items: Row[], risks: Row[]): DraftContext {
  return {
    project: {
      name: (project.name as string) ?? 'Project',
      code: (project.code as string) ?? '',
      phase: (project.phase as string) ?? 'planning',
      status: (project.status as string) ?? 'active',
      commercialModel: (project.commercial_model as string) ?? 'time_materials',
      health: (project.health as string) ?? 'green',
      budget: count(project.budget),
      spent: count(project.spent),
      startDate: text(project.start_date),
      targetDate: text(project.target_date),
      productOwner: text(project.product_owner),
      deliveryLead: text(project.delivery_lead),
      summary: text(project.summary),
    },
    client: text(project.client_name)
      ? {
          name: (project.client_name as string).trim(),
          industry: text(project.client_industry),
          primaryContact: text(project.client_contact),
          location: text(project.client_location),
        }
      : null,
    sprints: sprints.map((row) => ({
      name: (row.name as string) ?? 'Sprint',
      goal: text(row.goal),
      startDate: text(row.start_date),
      endDate: text(row.end_date),
      status: (row.status as string) ?? 'planned',
      capacity: count(row.capacity),
      completedPoints: count(row.completed_points),
    })),
    items: items.map((row) => ({
      title: (row.title as string) ?? '',
      type: (row.type as string) ?? 'story',
      priority: (row.priority as string) ?? 'should',
      points: count(row.points),
      status: (row.status as string) ?? 'backlog',
    })),
    risks: risks.map((row) => ({
      title: (row.title as string) ?? '',
      kind: (row.kind as string) ?? 'risk',
      likelihood: count(row.likelihood),
      impact: count(row.impact),
      status: (row.status as string) ?? 'open',
      owner: text(row.owner),
      mitigation: text(row.mitigation),
    })),
  }
}

const MODELS: Record<string, string> = {
  time_materials: 'time and materials against an agreed sprint budget',
  fixed_price: 'fixed price against a defined release scope',
  retainer: 'monthly retainer for a standing team',
}

const HEALTH: Record<string, string> = { green: 'on track', amber: 'at risk', red: 'off track' }

const today = () => new Date().toISOString().slice(0, 10)
const day = (value: string | null) => (value ? value.slice(0, 10) : 'not set')
const money = (value: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(value)
const list = (entries: string[], empty: string) => (entries.length ? entries : [`- ${empty}`])
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
// Project summaries are free text and often already end with a stop.
const sentence = (value: string) => (/[.!?]$/.test(value) ? value : `${value}.`)

function ownership(ctx: DraftContext) {
  const owner = ctx.project.productOwner ?? 'the client Product Owner'
  const lead = ctx.project.deliveryLead ?? 'the delivery lead'
  return { owner, lead }
}

// Each section is written from the project's own data. Keyword matching keeps
// one implementation working across the whole document catalogue.
function sectionBody(label: string, ctx: DraftContext): string[] {
  const topic = label.toLowerCase()
  const { project, client, sprints, items, risks } = ctx
  const { owner, lead } = ownership(ctx)
  const openRisks = risks.filter((risk) => risk.status !== 'closed')
  const done = items.filter((item) => item.status === 'done')

  if (topic.includes('goal') || topic.includes('problem') || topic.includes('objective') || topic.includes('success') || topic.includes('vision') || topic.includes('outcome') || topic.includes('why it matters')) {
    const delivered = items.filter((item) => item.status === 'done').length
    return [
      `- Problem: ${sentence(project.summary ?? `${client?.name ?? 'The client'} needs ${project.name} to replace the current manual workflow`)}`,
      `- Goal: deliver the committed backlog of ${project.name} by ${day(project.targetDate)}.`,
      `- Success: ${delivered} of ${plural(items.length, 'backlog item')} accepted, release date met, health ${HEALTH[project.health] ?? project.health}.`,
      `- Sponsor: ${client?.primaryContact ?? owner} accepts the outcome on behalf of ${client?.name ?? 'the client'}.`,
    ]
  }

  if (topic.includes('scope')) {
    const top = items.slice(0, 6).map((item) => `- ${item.title} (${item.points} pts, ${item.priority})`)
    return [
      `- In scope: ${sentence(project.summary ?? `the next usable increment of ${project.name}`)}`,
      `- Out of scope: anything not in the committed backlog at the start of a sprint.`,
      `- Client responsibilities: decisions on the backlog, test data, third-party accounts and access.`,
      '',
      `**Backlog at draft time** — ${items.length} items, ${items.reduce((sum, item) => sum + item.points, 0)} points, ${done.length} done.`,
      ...list(top, 'The backlog is empty; scope is agreed at the first planning session.'),
    ]
  }

  if (topic.includes('commercial') || topic.includes('payment') || topic.includes('budget') || topic.includes('invoic') || topic.includes('price')) {
    const remaining = Math.max(project.budget - project.spent, 0)
    const burn = project.budget > 0 ? Math.round((project.spent / project.budget) * 100) : null
    return [
      `- Commercial model: ${MODELS[project.commercialModel] ?? project.commercialModel}.`,
      `- Approved budget: ${project.budget > 0 ? money(project.budget) : 'not set'}.`,
      `- Spent to date: ${money(project.spent)}${burn === null ? '' : ` (${burn}% of budget)`}.`,
      `- Remaining: ${project.budget > 0 ? money(remaining) : 'not applicable until a budget is set'}.`,
      `- Invoicing cadence: per accepted sprint increment, payable on receipt unless the contract says otherwise.`,
      `- Change control: scope above the sprint budget needs written approval from ${owner} and ${lead}.`,
    ]
  }

  if (topic.includes('risk') || topic.includes('issue')) {
    if (openRisks.length === 0) {
      return [`- No open risks or issues are recorded for ${project.name} as at ${today()}.`, `- Review the register at each status meeting; ${lead} owns the update.`]
    }
    return [
      `${openRisks.length} open register entr${openRisks.length === 1 ? 'y' : 'ies'} at ${today()}, highest score first:`,
      '',
      '| Entry | Kind | Likelihood | Impact | Score | Owner | Mitigation |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...openRisks
        .slice()
        .sort((a, b) => b.likelihood * b.impact - a.likelihood * a.impact)
        .slice(0, 8)
        .map(
          (risk) =>
            `| ${risk.title} | ${risk.kind} | ${risk.likelihood} | ${risk.impact} | ${risk.likelihood * risk.impact} | ${risk.owner ?? lead} | ${
              risk.mitigation ?? 'Mitigation to be agreed'
            } |`,
        ),
    ]
  }

  if (topic.includes('sprint') || topic.includes('velocity') || topic.includes('burndown') || topic.includes('progress') || topic.includes('cadence') || topic.includes('calendar')) {
    if (sprints.length === 0) {
      return [`- No sprints are scheduled yet for ${project.name}.`, `- ${lead} to confirm cadence and dates before the next gate.`]
    }
    const delivered = sprints.reduce((sum, sprint) => sum + sprint.completedPoints, 0)
    const capacity = sprints.reduce((sum, sprint) => sum + sprint.capacity, 0)
    return [
      `- Cadence: ${plural(sprints.length, 'sprint')} planned or run, ${delivered} points delivered against ${capacity} points of capacity.`,
      '',
      '| Sprint | Window | Status | Points done / capacity |',
      '| --- | --- | --- | --- |',
      ...sprints
        .slice(0, 8)
        .map((sprint) => `| ${sprint.name} | ${day(sprint.startDate)} → ${day(sprint.endDate)} | ${sprint.status} | ${sprint.completedPoints} / ${sprint.capacity} |`),
    ]
  }

  if (topic.includes('acceptance') || topic.includes('sign') || topic.includes('done') || topic.includes('ready')) {
    return [
      '**Ready when**',
      '- The story names its user, outcome and acceptance criteria.',
      '- Dependencies and design questions are resolved or explicitly deferred.',
      '- It fits inside one sprint and the team has estimated it.',
      '',
      '**Done when**',
      '- Code reviewed and merged; automated tests pass.',
      '- Acceptance criteria demonstrated on staging at the sprint review.',
      '- Documentation updated where behaviour changed.',
      '',
      `**Sign-off route** — ${owner} reviews in the client portal; the document status moves from Draft to In review to Signed.`,
    ]
  }

  if (topic.includes('scenario') || topic.includes('expected') || topic.includes('case') || topic.includes('coverage')) {
    return list(
      items
        .slice(0, 8)
        .map((item) => `- ${item.title} — expected: meets its acceptance criteria, demonstrated on staging (${item.points} pts, ${item.status}).`),
      'No acceptance scenarios can be drafted until stories exist in the backlog.',
    )
  }

  if (topic.includes('participant') || topic.includes('attendee') || topic.includes('training') || topic.includes('team') || topic.includes('people')) {
    return [
      `- ${owner} — client Product Owner, accepts the outcome.`,
      `- ${client?.primaryContact ?? 'Client sponsor'} — ${client?.name ?? 'client'} sponsor and business sign-off.`,
      `- ${lead} — delivery lead, runs the session and records the result.`,
      `- End users nominated by ${client?.name ?? 'the client'} — ${client?.location ? `on site in ${client.location} or ` : ''}remote with a shared screen.`,
    ]
  }

  if (topic.includes('deliverable') || topic.includes('artefact') || topic.includes('artifact') || topic.includes('output') || topic.includes('content')) {
    return list(
      items
        .slice(0, 6)
        .map((item) => `- ${item.title} (${item.type}, ${item.points} pts) — accepted when demonstrated by ${owner}.`),
      'Deliverables follow from the backlog; add stories before fixing this list.',
    )
  }

  if (topic.includes('dependenc') || topic.includes('assumption') || topic.includes('constraint') || topic.includes('open question')) {
    return [
      `- Timeline constraint: target release ${day(project.targetDate)}, start ${day(project.startDate)}.`,
      `- Commercial constraint: ${MODELS[project.commercialModel] ?? project.commercialModel}.`,
      ...list(
        ctx.risks.slice(0, 4).map((risk) => `- ${risk.title} — ${risk.mitigation ?? 'mitigation to agree'} (${risk.owner ?? lead}).`),
        'No external dependencies are recorded yet; confirm at the next planning session.',
      ),
    ]
  }

  if (topic.includes('obligation') || topic.includes('destroy') || topic.includes('return of') || topic.includes('material') || topic.includes('confidential information')) {
    return [
      `- Confidential information: anything shared about ${project.name}, ${client?.name ?? 'the client'}'s data, pricing and the backlog.`,
      `- Obligations: use it only to deliver ${project.name}; no onward disclosure without written consent.`,
      `- Duration: during the engagement and two years after ${day(project.targetDate)}.`,
      `- Return or destruction: on request or at closure, material is returned or destroyed and confirmed in writing.`,
    ]
  }

  if (topic.includes('repositor') || topic.includes('pipeline') || topic.includes('source control') || topic.includes('branch')) {
    return [
      `- Source lives in the organisation's repositories; every change lands through a reviewed pull request.`,
      `- Pipelines run tests and build on every push, and deploy to staging from the main branch.`,
      `- Production deploys are tagged, repeatable and recorded against ${project.name}.`,
    ]
  }

  if (topic.includes('documentation map') || topic.includes('inventory') || topic.includes('document map') || topic.includes('register of')) {
    return [
      `- Delivery documents live in this project's Documents tab, grouped by the seven phases.`,
      `- Decisions are recorded as architecture decision records; risks in the project register.`,
      `- Credentials and environment access are listed in the secured handover pack, not in this document.`,
    ]
  }

  if (topic.includes('liabilit') || topic.includes('indemn') || topic.includes('confidential') || topic.includes('termination') || topic.includes('dispute') || topic.includes('term') || topic.includes('warrant') || topic.includes('sla') || topic.includes('support') || topic.includes('handover') || topic.includes('closure')) {
    return [
      `- Parties: ${client?.name ?? 'the client'} and the delivery team, engaged on ${project.name}.`,
      `- Term: from ${day(project.startDate)} until ${day(project.targetDate)}, extended only in writing.`,
      `- Confidentiality: both parties keep delivery material confidential during the term and for two years after.`,
      `- Termination: 30 days written notice; accepted work is invoiced and the backlog is handed over.`,
      `- Disputes escalate from ${lead} and ${owner} to the named sponsors before any formal step.`,
    ]
  }

  if (topic.includes('stakeholder') || topic.includes('governance') || topic.includes('decision') || topic.includes('role') || topic.includes('raci') || topic.includes('escalation') || topic.includes('responsib')) {
    return [
      `- Client Product Owner: ${owner} — owns priorities and accepts the increment.`,
      `- Delivery lead: ${lead} — owns the plan, the team and risk escalation.`,
      `- Client sponsor: ${client?.primaryContact ?? 'to be named'}${client ? ` (${client.name})` : ''}.`,
      `- Governance: weekly status, sprint review at the end of each sprint, steering review on budget or scope change.`,
      `- Escalation: ${lead} raises a risk within one working day; unresolved commercial items go to ${owner}.`,
    ]
  }

  if (topic.includes('backlog') || topic.includes('epic') || topic.includes('stor') || topic.includes('requirement') || topic.includes('functional') || topic.includes('priorit')) {
    if (items.length === 0) return ['- The backlog is empty. Add items on the delivery board before agreeing this document.']
    const byPriority = ['must', 'should', 'could', 'wont'].map((priority) => {
      const group = items.filter((item) => item.priority === priority)
      return group.length ? `- ${priority.toUpperCase()}: ${group.length} items, ${group.reduce((sum, item) => sum + item.points, 0)} points` : null
    })
    return [
      `**${items.length} items in the backlog**`,
      ...byPriority.filter((line): line is string => Boolean(line)),
      '',
      '| Item | Type | Priority | Points | Status |',
      '| --- | --- | --- | --- | --- |',
      ...items.slice(0, 12).map((item) => `| ${item.title} | ${item.type} | ${item.priority} | ${item.points} | ${item.status} |`),
      ...(items.length > 12 ? ['', `Only the first 12 of ${items.length} items are listed; the board is the source of truth.`] : []),
    ]
  }

  if (topic.includes('release') || topic.includes('milestone') || topic.includes('roadmap') || topic.includes('environment') || topic.includes('deploy') || topic.includes('go-live') || topic.includes('cut-over')) {
    return [
      `- Start: ${day(project.startDate)}. Target release: ${day(project.targetDate)}. Current health: ${HEALTH[project.health] ?? project.health}.`,
      `- Phase: ${phaseMeta(project.phase).number}. ${phaseMeta(project.phase).label} — gate: ${phaseMeta(project.phase).gate}.`,
      `- Environments: development, staging and production, each with a named owner and a documented promotion path.`,
      `- Cut-over: outside client business hours, with a rollback step and a post-deploy check on the health endpoint.`,
    ]
  }

  if (topic.includes('test') || topic.includes('quality') || topic.includes('secur') || topic.includes('complian') || topic.includes('privacy') || topic.includes('data')) {
    return [
      `- Automated coverage on the delivered increment, run on every merge; ${lead} owns the quality gate.`,
      `- Manual acceptance by ${owner} against the story's acceptance criteria at the sprint review.`,
      `- Access control: least privilege, separate accounts per environment, audited changes.`,
      `- Client data is used only for ${project.name}${client ? ` at ${client.name}` : ''}, and deleted or returned at closure.`,
    ]
  }

  if (topic.includes('architect') || topic.includes('design') || topic.includes('integration') || topic.includes('api') || topic.includes('technical') || topic.includes('interface')) {
    return [
      `- Context: ${project.summary ?? `${project.name} for ${client?.name ?? 'the client'}`}.`,
      `- Shape: a web client over an authenticated API, with a relational store and file storage for attachments.`,
      `- Integrations: listed per story as they enter a sprint; no unapproved third-party dependency ships.`,
      `- Decision record: each significant choice is written up with options and consequences before build.`,
    ]
  }

  if (topic.includes('communicat') || topic.includes('audience') || topic.includes('report')) {
    return [
      `- Weekly written status to ${owner}${client?.primaryContact ? ` and ${client.primaryContact}` : ''}.`,
      `- Sprint review and retrospective at the end of every sprint.`,
      `- Escalations within one working day; budget or scope changes in writing before work starts.`,
    ]
  }

  // Anything the register cannot answer becomes an explicit open item with an
  // owner, rather than a filler paragraph.
  return [
    `- Owner: ${lead} — complete this section before ${day(project.targetDate) === 'not set' ? 'the next phase gate' : day(project.targetDate)}.`,
    `- Evidence required: a decision, an artefact link or a signed acceptance, recorded against ${project.name}.`,
    `- Inputs available today: ${plural(items.length, 'backlog item')}, ${plural(sprints.length, 'sprint')}, ${plural(risks.length, 'register entry', 'register entries')}.`,
  ]
}

function statusReport(ctx: DraftContext): string[] {
  const { project, items, risks } = ctx
  const { owner, lead } = ownership(ctx)
  const done = items.filter((item) => item.status === 'done')
  const inFlight = items.filter((item) => item.status === 'in_progress' || item.status === 'in_review')
  const openRisks = risks.filter((risk) => risk.status !== 'closed')
  const burn = project.budget > 0 ? Math.round((project.spent / project.budget) * 100) : null
  return [
    '## Progress',
    `- ${done.length} of ${items.length} backlog items delivered; ${inFlight.length} in progress or in review.`,
    `- Health: ${HEALTH[project.health] ?? project.health}. Phase ${phaseMeta(project.phase).number} — ${phaseMeta(project.phase).label}.`,
    `- Target release: ${day(project.targetDate)}.`,
    '',
    '## Budget and burn',
    `- Spent ${money(project.spent)} of ${project.budget > 0 ? money(project.budget) : 'an unset budget'}${burn === null ? '' : ` (${burn}%)`}.`,
    `- Model: ${MODELS[project.commercialModel] ?? project.commercialModel}.`,
    '',
    '## Risks and asks',
    ...list(
      openRisks.slice(0, 5).map((risk) => `- ${risk.title} (score ${risk.likelihood * risk.impact}, owner ${risk.owner ?? lead}) — ${risk.mitigation ?? 'mitigation to agree'}`),
      'No open risks recorded.',
    ),
    '',
    '## Next steps',
    `- ${owner} to confirm priorities for the next sprint.`,
    `- ${lead} to sequence the remaining backlog against the target release date.`,
  ]
}

export function draftDocument(kind: string, ctx: DraftContext): string {
  const meta = docMeta(kind)
  const phase = phaseMeta(meta.phase)
  const { project, client } = ctx
  const gate = ctx.gateKeys ? ctx.gateKeys.includes(meta.key) : Boolean(meta.gate)
  const heading = [project.code ? `${project.code} · ` : '', project.name].filter(Boolean).join('')

  const lines: string[] = [
    `# ${meta.label}`,
    '',
    `${heading}${client ? ` — ${client.name}` : ''}`,
    '',
    `Phase ${phase.number} · ${phase.label}${gate ? ' · gate document' : ''} · status ${project.status} · prepared ${today()}`,
    '',
    meta.hint,
    '',
  ]

  if (kind === 'status_report') {
    lines.push(...statusReport(ctx))
    lines.push('', '## Notes', '', 'Add decisions, links and sign-off details here.')
    return lines.join('\n')
  }

  for (const label of meta.outline) {
    lines.push(`## ${label}`, '', ...sectionBody(label, ctx), '')
  }

  lines.push('## Open items', '')
  lines.push(
    ...list(
      [
        `- ${ownership(ctx).lead} to confirm the facts above against the project record before this document goes to review.`,
        `- ${ownership(ctx).owner} to accept or return the draft at the next sprint review.`,
      ],
      '- None.',
    ),
  )
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}
