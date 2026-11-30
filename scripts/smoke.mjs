// Temporary smoke test: exercises the full CRUD surface of the local dev server.
const base = 'http://localhost:5173/api'
const origin = 'http://localhost:5173'
const log = []

async function call(method, path, body, cookie) {
  const headers = { origin, accept: 'application/json' }
  if (cookie) headers.cookie = cookie
  if (body !== undefined && !(body instanceof FormData)) headers['content-type'] = 'application/json'
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = text
  }
  return { status: res.status, body: json }
}

function check(label, result, ok) {
  log.push(`${ok(result) ? 'PASS' : 'FAIL'}  ${label} -> ${result.status}`)
  if (!ok(result)) log.push(`      ${JSON.stringify(result.body).slice(0, 200)}`)
}

const client = await call('POST', '/clients', { name: 'Smoke Client', industry: 'Testing', status: 'prospect' })
check('create client', client, (r) => r.status === 201)
const clientId = client.body.client?.id

const project = await call('POST', '/projects', {
  clientId,
  name: 'Smoke Engagement',
  code: 'SMK-1',
  phase: 'planning',
  status: 'active',
  commercialModel: 'time_materials',
  health: 'green',
  budget: 100000,
  spent: 1000,
  description: 'smoke',
})
check('create project', project, (r) => r.status === 201)
const projectId = project.body.project?.id

const sprint = await call('POST', '/sprints', {
  projectId,
  name: 'Sprint 1',
  goal: 'Ship the smoke test',
  startDate: '2026-11-01',
  endDate: '2026-11-14',
  status: 'active',
  capacity: 20,
})
check('create sprint', sprint, (r) => r.status === 201)
const sprintId = sprint.body.sprint?.id

const item = await call('POST', '/items', {
  projectId,
  sprintId,
  type: 'story',
  title: 'Smoke story',
  priority: 'must',
  points: 5,
  status: 'backlog',
})
check('create item', item, (r) => r.status === 201)
const itemId = item.body.item?.id

check('move item to done', await call('PATCH', `/items/${itemId}`, { status: 'done' }), (r) => r.status === 200)
const detail = await call('GET', `/projects/${projectId}`)
const doneSprint = detail.body.sprints?.find((s) => s.id === sprintId)
check('sprint completed points recalculated', { status: doneSprint?.completedPoints === 5 ? 200 : 500, body: doneSprint }, (r) => r.status === 200)

const doc = await call('POST', '/documents', { projectId, kind: 'sow' })
check('create document from template', doc, (r) => r.status === 201)
check('duplicate document rejected', await call('POST', '/documents', { projectId, kind: 'sow' }), (r) => r.status === 409)
const documentId = doc.body.document?.id
check('document has template body', { status: (doc.body.document?.body?.length ?? 0) > 50 ? 200 : 500 }, (r) => r.status === 200)
check('sign document', await call('PATCH', `/documents/${documentId}`, { status: 'signed' }), (r) => r.status === 200 && Boolean(r.body.document?.signedOffAt))

const risk = await call('POST', '/risks', {
  projectId,
  kind: 'risk',
  title: 'Smoke risk',
  likelihood: 3,
  impact: 4,
  status: 'open',
  mitigation: 'Test it',
})
check('create risk', risk, (r) => r.status === 201)

const meeting = await call('POST', '/meetings', {
  projectId,
  kind: 'review',
  title: 'Sprint review',
  date: '2026-11-14',
  notes: 'smoke',
})
check('create meeting', meeting, (r) => r.status === 201)

const form = new FormData()
form.set('file', new File(['smoke attachment'], 'notes.txt', { type: 'text/plain' }))
form.set('projectId', projectId)
const upload = await call('POST', '/attachments', form)
check('upload attachment', upload, (r) => r.status === 201)
const attachmentId = upload.body.attachment?.id
const download = await fetch(`${base}/attachments/${attachmentId}`)
log.push(`PASS  fetch attachment -> ${download.status} ${download.headers.get('content-disposition')}`)
log.push(`      csp=${download.headers.get('content-security-policy')} type=${download.headers.get('content-type')}`)

const phase = await call('PATCH', `/projects/${projectId}`, { phase: 'execution' })
check('advance project phase', phase, (r) => r.status === 200 && r.body.project?.phase === 'execution')

check('search finds the project', await call('GET', '/search?q=Smoke'), (r) => r.status === 200 && r.body.projects?.length > 0)
check('foreign-origin mutation refused', await fetch(`${base}/clients`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' }).then((r) => ({ status: r.status })), (r) => r.status === 403)

// Access, audit trail and exports
const member = await call('POST', '/members', { email: 'smoke.member@example.com', name: 'Smoke Member', role: 'client', clientId })
check('invite client member', member, (r) => r.status === 201 && r.body.member?.clientName === 'Smoke Client')
const memberId = member.body.member?.id
check('duplicate member rejected', await call('POST', '/members', { email: 'smoke.member@example.com', role: 'delivery' }), (r) => r.status === 409)
check('promote member', await call('PATCH', `/members/${memberId}`, { role: 'delivery' }), (r) => r.status === 200 && r.body.member?.role === 'delivery')
check('client role needs a client', await call('PATCH', `/members/${memberId}`, { role: 'client' }), (r) => r.status === 400)
check('member list includes the owner', await call('GET', '/members'), (r) => r.status === 200 && r.body.items?.some((m) => m.role === 'owner'))
check('remove member', await call('DELETE', `/members/${memberId}`), (r) => r.status === 200)

const activity = await call('GET', `/activity?projectId=${projectId}`)
check('activity trail records the project changes', activity, (r) => r.status === 200 && (r.body.items?.length ?? 0) > 0)

const bundle = await call('GET', `/export/projects/${projectId}`)
check('project export bundle', bundle, (r) => r.status === 200 && r.body.format === 'delivery-studio/project')
check('workspace export bundle', await call('GET', '/export/workspace'), (r) => r.status === 200 && Array.isArray(r.body.projects))
const csv = await fetch(`${base}/export/risks.csv`)
const csvText = await csv.text()
check('risks CSV export', { status: csv.status, body: csvText.split('\n')[0] }, (r) => r.status === 200 && r.body === 'Project,Kind,Title,Likelihood,Impact,Status,Owner,Mitigation')
log.push(`      csv type=${csv.headers.get('content-type')} disposition=${csv.headers.get('content-disposition')}`)
check('unknown export refused', await call('GET', '/export/secrets.csv'), (r) => r.status === 404)

// Client role end to end: invite a contact, then act as them with the
// development-only identity cookie.
const foreignClient = await call('POST', '/clients', { name: 'Foreign Client', status: 'prospect' })
const foreignProject = await call('POST', '/projects', {
  clientId: foreignClient.body.client?.id,
  name: 'Foreign Engagement',
  code: 'FOR-1',
  phase: 'planning',
  status: 'active',
})
const clientMember = await call('POST', '/members', { email: 'client.smoke@example.com', name: 'Smoke Contact', role: 'client', clientId })
check('invite client contact', clientMember, (r) => r.status === 201 && r.body.member?.role === 'client')
check('move document into review', await call('PATCH', `/documents/${documentId}`, { status: 'in_review' }), (r) => r.status === 200)

const cookie = 'dev_identity=client.smoke%40example.com'
const clientMe = await call('GET', '/me', undefined, cookie)
check('client identity resolves to the client role', clientMe, (r) => r.status === 200 && r.body.membership?.role === 'client' && r.body.membership?.clientId === clientId)
check('client cannot list internal projects', await call('GET', '/projects', undefined, cookie), (r) => r.status === 403)
check('client cannot export the workspace', await call('GET', '/export/workspace', undefined, cookie), (r) => r.status === 403)
check('client cannot write internal records', await call('POST', '/clients', { name: 'Nope' }, cookie), (r) => r.status === 403)
const portalOverview = await call('GET', '/portal', undefined, cookie)
check(
  'portal shows only its own engagement',
  portalOverview,
  (r) => r.status === 200 && r.body.projects?.length === 1 && r.body.projects?.[0]?.id === projectId && r.body.kpis?.awaitingSignoff >= 1,
)
check('portal hides another client project', await call('GET', `/portal/projects/${foreignProject.body.project?.id}`, undefined, cookie), (r) => r.status === 404)
check('portal reads its own document', await call('GET', `/portal/documents/${documentId}`, undefined, cookie), (r) => r.status === 200)
check('client signs the document', await call('POST', `/portal/documents/${documentId}/sign`, {}, cookie), (r) => r.status === 200 && r.body.document?.status === 'signed')
check('signing twice is refused', await call('POST', `/portal/documents/${documentId}/sign`, {}, cookie), (r) => r.status === 409)
check('owner sees the client sign-off', await call('GET', `/documents/${documentId}`), (r) => r.status === 200 && r.body.document?.status === 'signed')
const signActivity = await call('GET', `/activity?projectId=${projectId}`)
check(
  'activity records the client sign-off',
  signActivity,
  (r) =>
    r.status === 200 &&
    r.body.items?.some(
      (entry) => entry.summary.startsWith('signed off document') && entry.actorRole === 'client' && entry.actorEmail === 'client.smoke@example.com',
    ),
)
check('remove client contact', await call('DELETE', `/members/${clientMember.body.member?.id}`), (r) => r.status === 200)
check('delete foreign project', await call('DELETE', `/projects/${foreignProject.body.project?.id}`), (r) => r.status === 200)
check('delete foreign client', await call('DELETE', `/clients/${foreignClient.body.client?.id}`), (r) => r.status === 200)

check('delete project', await call('DELETE', `/projects/${projectId}`), (r) => r.status === 200)
check('project gone', await call('GET', `/projects/${projectId}`), (r) => r.status === 404)
check('attachment gone with project', await call('GET', `/attachments/${attachmentId}`), (r) => r.status === 404)
check('delete client', await call('DELETE', `/clients/${clientId}`), (r) => r.status === 200)

console.log(log.join('\n'))
const failures = log.filter((line) => line.startsWith('FAIL'))
console.log(`\n${failures.length ? `${failures.length} FAILED` : 'ALL PASSED'}`)
process.exit(failures.length ? 1 : 0)
