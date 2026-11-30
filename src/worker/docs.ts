import { docMeta } from '../shared/types'

// Every document starts as a lightweight, living outline rather than a blank
// page: the team fills it in as the engagement moves.
export function documentTemplate(kind: string, project: { name: string; clientName?: string | null; code?: string }): string {
  const meta = docMeta(kind)
  const heading = [project.code ? `${project.code} · ` : '', project.name].join('')
  const lines = [
    `# ${meta.label}`,
    '',
    `${heading}${project.clientName ? ` — ${project.clientName}` : ''}`,
    '',
    meta.hint,
    '',
    '## Sections',
    ...(meta.outline.length ? meta.outline.map((section) => `- ${section}`) : ['- Notes']),
    '',
    '## Notes',
    '',
    'Add decisions, links and sign-off details here.',
  ]
  return lines.join('\n')
}

// A few documents carry enough substance in the seed to show what "just enough
// documentation" looks like in practice.
export const SAMPLE_BODIES: Record<string, (project: string, client: string) => string> = {
  sow: (project, client) =>
    [
      `# Statement of Work`,
      '',
      `${project} — ${client}`,
      '',
      '## Scope',
      '- Discovery, design and delivery of the first usable release.',
      '- Environments, CI/CD and automated tests are part of delivery, not an add-on.',
      '- Content, data migration and third-party licences are client responsibilities.',
      '',
      '## Commercial model',
      '- Time and materials against the agreed sprint budget.',
      '- Fixed: monthly budget cap and the release date. Flexible: scope, reprioritised each sprint.',
      '- Invoiced per sprint on acceptance of the increment.',
      '',
      '## Acceptance and change',
      '- Each sprint ends with a demo; accepted stories count as delivered.',
      '- New scope enters the backlog and displaces something of equal size, or moves the date.',
      '- Change requests above 10% of the sprint budget need written approval from both sides.',
    ].join('\n'),
  charter: (project, client) =>
    [
      `# Project Charter`,
      '',
      `${project} — ${client}`,
      '',
      '## Problem and goals',
      '- Replace the current manual workflow with one shared system of record.',
      '- Success: 80% of weekly transactions in the new tool within two months of go-live.',
      '- Success: median task time reduced by a third, measured in the first month.',
      '',
      '## Scope boundaries',
      '- In: the core workflow, single sign-on, reporting and the migration of open records.',
      '- Out: mobile apps, billing integration and historical archive migration (phase two).',
      '',
      '## Governance',
      '- Client Product Owner holds decision authority on the backlog.',
      '- Weekly steering call: progress, budget burn and escalations.',
      '- The delivery lead owns the plan and raises risks within one working day.',
    ].join('\n'),
  definition: () =>
    [
      '# Definition of Ready / Done',
      '',
      '## Ready',
      '- Story has a clear user, outcome and acceptance criteria.',
      '- Dependencies and design questions are resolved or explicitly deferred.',
      '- Small enough to finish inside one sprint; estimated by the team.',
      '',
      '## Done',
      '- Code reviewed and merged; automated tests pass in CI.',
      '- Acceptance criteria verified, including accessibility and error states.',
      '- Deployed to staging and demonstrated at the sprint review.',
      '- Documentation updated where behaviour changed.',
    ].join('\n'),
  retro: () =>
    [
      '# Retrospective Actions',
      '',
      '## What went well',
      '- Demo feedback arrived early enough to change the next sprint.',
      '- Pairing on the integration shortened the review cycle.',
      '',
      '## What to improve',
      '- Stories arrived at planning without acceptance criteria twice.',
      '- Staging was unavailable for a full day after the migration.',
      '',
      '## Actions',
      '- Refinement moved to two days before planning — delivery lead, this sprint.',
      '- Add a staging health check to the deployment pipeline — DevOps, next sprint.',
    ].join('\n'),
  status_report: (project, client) =>
    [
      '# Status Report',
      '',
      `${project} — ${client}`,
      '',
      '## Progress',
      '- On track for the next release milestone.',
      '- Two sprints delivered against the roadmap; one story carried over.',
      '',
      '## Budget and burn',
      '- Spent to date against the approved budget, forecast within tolerance.',
      '- No change requests open; one change request pending client approval.',
      '',
      '## Risks and asks',
      '- Client-side SSO test accounts are still outstanding; needed before UAT.',
      '- Decision needed on the reporting export format.',
    ].join('\n'),
}
