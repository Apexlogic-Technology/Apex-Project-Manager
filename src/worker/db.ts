import type { MiddlewareHandler } from 'hono'

import type { AppContext, Database } from './env'

// Each deployed schema change must be a new, append-only migration.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
    sub TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT,
    picture TEXT,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    password_hash TEXT NOT NULL,
    password_reset_required BOOLEAN NOT NULL DEFAULT TRUE,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    account_sub TEXT NOT NULL REFERENCES accounts(sub) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL,
    last_seen_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_sub, expires_at)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    email TEXT PRIMARY KEY,
    window_started_at BIGINT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    locked_until BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS workspaces (
    owner_sub TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    seeded_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    name TEXT NOT NULL,
    industry TEXT,
    website TEXT,
    location TEXT,
    primary_contact TEXT,
    email TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    hue INTEGER NOT NULL DEFAULT 220,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS clients_owner ON clients(owner_sub, name)`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    client_id TEXT,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    phase TEXT NOT NULL DEFAULT 'planning',
    status TEXT NOT NULL DEFAULT 'active',
    commercial_model TEXT NOT NULL DEFAULT 'time_materials',
    health TEXT NOT NULL DEFAULT 'green',
    budget INTEGER NOT NULL DEFAULT 0,
    spent INTEGER NOT NULL DEFAULT 0,
    start_date TEXT,
    target_date TEXT,
    product_owner TEXT,
    delivery_lead TEXT,
    summary TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner_sub, phase, status)`,
  `CREATE TABLE IF NOT EXISTS sprints (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    goal TEXT,
    start_date TEXT,
    end_date TEXT,
    status TEXT NOT NULL DEFAULT 'planned',
    capacity INTEGER NOT NULL DEFAULT 0,
    completed_points INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sprints_owner ON sprints(owner_sub, project_id, start_date)`,
  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    project_id TEXT NOT NULL,
    sprint_id TEXT,
    type TEXT NOT NULL DEFAULT 'story',
    title TEXT NOT NULL,
    description TEXT,
    acceptance TEXT,
    priority TEXT NOT NULL DEFAULT 'should',
    points INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'backlog',
    assignee TEXT,
    position REAL NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS items_owner ON items(owner_sub, project_id, status, position)`,
  `CREATE INDEX IF NOT EXISTS items_sprint ON items(owner_sub, sprint_id)`,
  `CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    project_id TEXT NOT NULL,
    phase TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    owner TEXT,
    body TEXT NOT NULL DEFAULT '',
    signed_off_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS documents_owner ON documents(owner_sub, project_id, phase)`,
  `CREATE INDEX IF NOT EXISTS documents_status ON documents(owner_sub, status, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS risks (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    project_id TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'risk',
    likelihood INTEGER NOT NULL DEFAULT 3,
    impact INTEGER NOT NULL DEFAULT 3,
    status TEXT NOT NULL DEFAULT 'open',
    owner TEXT,
    mitigation TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS risks_owner ON risks(owner_sub, project_id, status)`,
  `CREATE TABLE IF NOT EXISTS meetings (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    project_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'status',
    title TEXT NOT NULL,
    held_at BIGINT NOT NULL,
    attendees TEXT,
    notes TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS meetings_owner ON meetings(owner_sub, project_id, held_at DESC)`,
  `CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    mime TEXT NOT NULL,
    project_id TEXT,
    document_id TEXT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS attachments_owner ON attachments(owner_sub, project_id, document_id)`,
  // Workspace members. The workspace owner has their own row (role 'owner',
  // member_sub set) so the team can be listed; everyone else joins by email the
  // first time they sign in.
  `CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    member_sub TEXT,
    email TEXT NOT NULL,
    name TEXT,
    role TEXT NOT NULL DEFAULT 'delivery',
    client_id TEXT,
    status TEXT NOT NULL DEFAULT 'invited',
    last_seen_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members(owner_sub, email)`,
  // Append-only trail of every change, read by project activity and the audit
  // view. Rows are never updated or deleted except with the whole workspace.
  `CREATE TABLE IF NOT EXISTS audit (
    id TEXT PRIMARY KEY,
    owner_sub TEXT NOT NULL,
    actor_sub TEXT NOT NULL,
    actor_name TEXT,
    actor_email TEXT,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    project_id TEXT,
    summary TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS audit_owner ON audit(owner_sub, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS audit_project ON audit(owner_sub, project_id, created_at DESC)`,
]

const MIGRATIONS = [
  { version: 1, statements: SCHEMA },
  {
    version: 2,
    statements: [
      `ALTER TABLE workspaces ALTER COLUMN seeded_at TYPE BIGINT, ALTER COLUMN created_at TYPE BIGINT`,
      `ALTER TABLE clients ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE projects ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE sprints ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE items ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE documents ALTER COLUMN signed_off_at TYPE BIGINT, ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE risks ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE meetings ALTER COLUMN held_at TYPE BIGINT, ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE attachments ALTER COLUMN created_at TYPE BIGINT`,
      `ALTER TABLE members ALTER COLUMN last_seen_at TYPE BIGINT, ALTER COLUMN created_at TYPE BIGINT, ALTER COLUMN updated_at TYPE BIGINT`,
      `ALTER TABLE audit ALTER COLUMN created_at TYPE BIGINT`,
    ],
  },
  {
    version: 3,
    statements: [
      `CREATE TABLE IF NOT EXISTS account_security (
        account_sub TEXT PRIMARY KEY REFERENCES accounts(sub) ON DELETE CASCADE,
        totp_secret TEXT,
        pending_totp_secret TEXT,
        totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS totp_recovery_codes (
        account_sub TEXT NOT NULL REFERENCES accounts(sub) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        used_at BIGINT,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (account_sub, code_hash)
      )`,
      `CREATE TABLE IF NOT EXISTS login_challenges (
        token_hash TEXT PRIMARY KEY,
        account_sub TEXT NOT NULL REFERENCES accounts(sub) ON DELETE CASCADE,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS login_challenges_expiry ON login_challenges(expires_at)`,
      `CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token_hash TEXT PRIMARY KEY,
        account_sub TEXT NOT NULL REFERENCES accounts(sub) ON DELETE CASCADE,
        expires_at BIGINT NOT NULL,
        used_at BIGINT,
        created_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_reset_tokens(expires_at)`,
      `CREATE TABLE IF NOT EXISTS password_reset_requests (
        email TEXT PRIMARY KEY,
        requested_at BIGINT NOT NULL
      )`,
    ],
  },
  {
    version: 4,
    statements: [
      `CREATE TABLE IF NOT EXISTS github_installations (
        owner_sub TEXT PRIMARY KEY,
        installation_id BIGINT NOT NULL,
        account_login TEXT NOT NULL,
        account_type TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS github_install_states (
        token_hash TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        account_sub TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS github_install_states_expiry ON github_install_states(expires_at)`,
      `CREATE TABLE IF NOT EXISTS github_repositories (
        owner_sub TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        repository_id BIGINT NOT NULL,
        full_name TEXT NOT NULL,
        default_branch TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (owner_sub, project_id)
      )`,
      `CREATE TABLE IF NOT EXISTS github_issue_links (
        owner_sub TEXT NOT NULL,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        repository_id BIGINT NOT NULL,
        issue_number BIGINT NOT NULL,
        issue_url TEXT NOT NULL,
        github_state TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (owner_sub, repository_id, issue_number),
        UNIQUE (owner_sub, item_id)
      )`,
    ],
  },
  {
    version: 5,
    statements: [
      `CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `INSERT INTO app_settings (key, value, updated_at) VALUES ('backup_retention_days', '30', FLOOR(EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT) ON CONFLICT (key) DO NOTHING`,
      `CREATE TABLE IF NOT EXISTS invoice_counters (
        owner_sub TEXT PRIMARY KEY,
        next_number BIGINT NOT NULL DEFAULT 1
      )`,
      `CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        client_id TEXT,
        project_id TEXT,
        invoice_number TEXT NOT NULL,
        client_name TEXT NOT NULL,
        project_name TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued')),
        issue_date TEXT NOT NULL,
        due_date TEXT,
        tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
        subtotal_cents BIGINT NOT NULL,
        tax_cents BIGINT NOT NULL,
        total_cents BIGINT NOT NULL,
        notes TEXT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE (owner_sub, invoice_number)
      )`,
      `CREATE INDEX IF NOT EXISTS invoices_owner ON invoices(owner_sub, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS time_entries (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        project_id TEXT NOT NULL,
        account_sub TEXT NOT NULL,
        user_name TEXT NOT NULL,
        work_date TEXT NOT NULL,
        minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
        description TEXT NOT NULL,
        billable BOOLEAN NOT NULL DEFAULT TRUE,
        rate_cents BIGINT NOT NULL DEFAULT 0 CHECK (rate_cents >= 0),
        invoice_id TEXT REFERENCES invoices(id) ON DELETE SET NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS time_entries_owner_project ON time_entries(owner_sub, project_id, work_date DESC)`,
      `CREATE INDEX IF NOT EXISTS time_entries_invoice ON time_entries(owner_sub, invoice_id)`,
      `CREATE TABLE IF NOT EXISTS invoice_lines (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        time_entry_id TEXT,
        description TEXT NOT NULL,
        minutes INTEGER NOT NULL,
        rate_cents BIGINT NOT NULL,
        amount_cents BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS invoice_lines_invoice ON invoice_lines(owner_sub, invoice_id)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_time_entry ON invoice_lines(owner_sub, time_entry_id) WHERE time_entry_id IS NOT NULL`,
    ],
  },
  {
    version: 6,
    statements: [
      // Platform branding: the workspace name lives on workspaces, the logo and
      // tagline live here so the sidebar, portal and emails can use them.
      `CREATE TABLE IF NOT EXISTS workspace_branding (
        owner_sub TEXT PRIMARY KEY,
        tagline TEXT,
        logo_data TEXT,
        logo_mime TEXT,
        updated_at BIGINT NOT NULL
      )`,
      // One conversation per thread, either a client chat or a support ticket.
      // unread counters are kept per side so the badge does not need a join.
      `CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        client_id TEXT NOT NULL,
        project_id TEXT,
        kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat','ticket')),
        subject TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
        priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
        created_by_role TEXT NOT NULL,
        unread_internal INTEGER NOT NULL DEFAULT 0,
        unread_client INTEGER NOT NULL DEFAULT 0,
        last_message_at BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS threads_owner ON threads(owner_sub, status, last_message_at DESC)`,
      `CREATE INDEX IF NOT EXISTS threads_client ON threads(owner_sub, client_id, last_message_at DESC)`,
      `CREATE TABLE IF NOT EXISTS thread_messages (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
        author_sub TEXT,
        author_name TEXT,
        author_role TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS thread_messages_thread ON thread_messages(owner_sub, thread_id, created_at)`,
    ],
  },
  {
    version: 7,
    statements: [
      // Paystack payments for invoices. The status check widens so an invoice
      // can be marked paid, and every attempt is kept as its own payment row so
      // a webhook and a browser callback can both settle the same reference
      // without double-crediting it.
      // Drop whatever the original column-level status check was named, then
      // recreate it with the wider set of statuses.
      `DO $$
       DECLARE constraint_name record;
       BEGIN
         FOR constraint_name IN
           SELECT conname FROM pg_constraint
           WHERE conrelid = 'invoices'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%status%'
         LOOP
           EXECUTE format('ALTER TABLE invoices DROP CONSTRAINT %I', constraint_name.conname);
         END LOOP;
       END $$`,
      `ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK (status IN ('draft','issued','paid','cancelled'))`,
      `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS paid_at BIGINT`,
      `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_reference TEXT`,
      `CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        provider TEXT NOT NULL DEFAULT 'paystack' CHECK (provider IN ('paystack','manual')),
        reference TEXT NOT NULL UNIQUE,
        amount_cents BIGINT NOT NULL,
        currency TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','abandoned')),
        channel TEXT,
        customer_email TEXT,
        paid_at BIGINT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS payments_invoice ON payments(owner_sub, invoice_id)`,
      `CREATE INDEX IF NOT EXISTS payments_owner ON payments(owner_sub, created_at DESC)`,
    ],
  },
  {
    version: 8,
    statements: [
      // Recurring commitments that are not projects: maintenance and support
      // retainers, and service renewals such as domains, servers and hosting.
      // Amounts are in minor units and each row keeps its own billing cycle and
      // next renewal date so the register can warn before one lapses.
      `CREATE TABLE IF NOT EXISTS service_agreements (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL,
        client_id TEXT,
        kind TEXT NOT NULL DEFAULT 'support' CHECK (kind IN ('support','renewal')),
        name TEXT NOT NULL,
        provider TEXT,
        amount_cents BIGINT NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
        currency TEXT NOT NULL DEFAULT 'GHS',
        cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (cycle IN ('monthly','quarterly','yearly')),
        start_date TEXT,
        next_renewal TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
        auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
        notes TEXT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS service_agreements_owner ON service_agreements(owner_sub, kind, status)`,
      `CREATE INDEX IF NOT EXISTS service_agreements_renewal ON service_agreements(owner_sub, next_renewal)`,
    ],
  },
  {
    version: 9,
    statements: [
      // A renewal invoice is an ordinary invoice linked to the agreement it
      // renews, so the client pays it through the same Paystack checkout and
      // settlement can move the renewal date forward.
      `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS service_id TEXT`,
      `CREATE INDEX IF NOT EXISTS invoices_service ON invoices(owner_sub, service_id)`,
    ],
  },
  {
    version: 10,
    statements: [
      // Marketing retainers and maintenance plans are services delivered on
      // their own, apart from projects, and a marketing retainer can carry its
      // own maintenance deliverables for the client.
      `DO $$
       DECLARE constraint_name record;
       BEGIN
         FOR constraint_name IN
           SELECT conname FROM pg_constraint
           WHERE conrelid = 'service_agreements'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%kind%'
         LOOP
           EXECUTE format('ALTER TABLE service_agreements DROP CONSTRAINT %I', constraint_name.conname);
         END LOOP;
       END $$`,
      `ALTER TABLE service_agreements ADD CONSTRAINT service_agreements_kind_check CHECK (kind IN ('support','renewal','marketing','maintenance'))`,
      // A Paystack plan lets a saved card renew a retainer automatically.
      `ALTER TABLE service_agreements ADD COLUMN IF NOT EXISTS plan_code TEXT`,
      `ALTER TABLE service_agreements ADD COLUMN IF NOT EXISTS subscription_code TEXT`,
      `CREATE UNIQUE INDEX IF NOT EXISTS service_agreements_plan ON service_agreements(plan_code) WHERE plan_code IS NOT NULL`,
      `CREATE TABLE IF NOT EXISTS service_deliverables (
        id TEXT PRIMARY KEY,
        owner_sub TEXT NOT NULL REFERENCES accounts(sub),
        service_id TEXT NOT NULL REFERENCES service_agreements(id) ON DELETE CASCADE,
        category TEXT NOT NULL DEFAULT 'maintenance' CHECK (category IN ('campaign','content','maintenance','reporting')),
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done')),
        due_date DATE,
        completed_at BIGINT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS service_deliverables_service ON service_deliverables(owner_sub, service_id, status, due_date)`,
      // Time can be submitted for approval and only approved time can be locked
      // or invoiced by an owner. Drafts stay editable.
      `ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected'))`,
      `ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS submitted_at BIGINT`,
      `ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS reviewed_at BIGINT`,
      `CREATE INDEX IF NOT EXISTS time_entries_status ON time_entries(owner_sub, status)`,
      // Keep who signed and from where, so a disputed sign-off has evidence.
      `ALTER TABLE documents ADD COLUMN IF NOT EXISTS signed_off_ip TEXT`,
      `ALTER TABLE documents ADD COLUMN IF NOT EXISTS signed_off_agent TEXT`,
      // Dunning: the last reminder sent for an overdue invoice.
      `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS last_reminded_at BIGINT`,
    ],
  },
  {
    version: 11,
    statements: [
      // Projects can be priced in cedis or US dollars; invoices inherit the
      // project's currency so a USD engagement is billed and receipted in USD.
      `ALTER TABLE projects ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'GHS'`,
      `DO $$
       BEGIN
         IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_currency_check') THEN
           ALTER TABLE projects ADD CONSTRAINT projects_currency_check CHECK (currency IN ('GHS','USD'));
         END IF;
       END $$`,
    ],
  },
  {
    version: 12,
    statements: [
      `CREATE TABLE IF NOT EXISTS api_rate_limits (
        bucket_key TEXT PRIMARY KEY,
        window_started_at BIGINT NOT NULL,
        request_count INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS api_rate_limits_window ON api_rate_limits(window_started_at)`,
    ],
  },
]
const ready = new WeakMap<object, Promise<void>>()

export async function ensureSchema(db: Database): Promise<void> {
  let pending = ready.get(db)
  if (!pending) {
    pending = (async () => {
      await db.prepare(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at BIGINT NOT NULL)`).run()
      const current = await db.prepare(`SELECT MAX(version) AS version FROM schema_migrations`).first<{ version: number | null }>()
      let version = Number(current?.version ?? 0)
      for (const migration of MIGRATIONS) {
        if (version >= migration.version) continue
        await db.batch([
          ...migration.statements.map((sql) => db.prepare(sql)),
          db.prepare(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`).bind(migration.version, now()),
        ])
        version = migration.version
      }
    })().catch((error) => {
      ready.delete(db)
      throw error
    })
    ready.set(db, pending)
  }
  await pending
}

/** Rejects early with a clear message when PostgreSQL is not configured. */
export const requireDb: MiddlewareHandler<AppContext> = async (c, next) => {
  const db = c.env.DB
  if (!db) {
    return c.json(
      { error: 'database_missing', message: 'PostgreSQL is not configured. Set DATABASE_URL and redeploy.' },
      503,
    )
  }
  await ensureSchema(db)
  c.set('db', db)
  await next()
}

export const id = () => crypto.randomUUID()
export const now = () => Date.now()

export function hueFor(text: string): number {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

type Row = Record<string, unknown>

const num = (value: unknown, fallback = 0) => (value === null || value === undefined ? fallback : Number(value))
const text = (value: unknown) => (value === null || value === undefined ? null : String(value))

export function mapClient(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    industry: text(r.industry),
    website: text(r.website),
    location: text(r.location),
    primaryContact: text(r.primary_contact),
    email: text(r.email),
    status: r.status as 'prospect' | 'active' | 'past',
    hue: num(r.hue, 220),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
    ...(r.project_count !== undefined ? { projectCount: num(r.project_count) } : {}),
    ...(r.active_count !== undefined ? { activeCount: num(r.active_count) } : {}),
    ...(r.contract_value !== undefined ? { contractValue: num(r.contract_value) } : {}),
  }
}

export function mapProject(r: Row) {
  return {
    id: r.id as string,
    clientId: text(r.client_id),
    clientName: text(r.client_name),
    name: r.name as string,
    code: (r.code as string) ?? '',
    phase: r.phase as 'planning',
    status: r.status as 'active',
    commercialModel: r.commercial_model as 'time_materials',
    health: r.health as 'green',
    currency: r.currency === 'USD' ? ('USD' as const) : ('GHS' as const),
    budget: num(r.budget),
    spent: num(r.spent),
    startDate: text(r.start_date),
    targetDate: text(r.target_date),
    productOwner: text(r.product_owner),
    deliveryLead: text(r.delivery_lead),
    summary: text(r.summary),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
    ...(r.open_items !== undefined ? { openItems: num(r.open_items) } : {}),
    ...(r.done_items !== undefined ? { doneItems: num(r.done_items) } : {}),
    ...(r.open_risks !== undefined ? { openRisks: num(r.open_risks) } : {}),
    ...(r.docs_signed !== undefined ? { docsSigned: num(r.docs_signed) } : {}),
    ...(r.docs_total !== undefined ? { docsTotal: num(r.docs_total) } : {}),
  }
}

export function mapSprint(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    name: r.name as string,
    goal: text(r.goal),
    startDate: text(r.start_date),
    endDate: text(r.end_date),
    status: r.status as 'planned',
    capacity: num(r.capacity),
    completedPoints: num(r.completed_points),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
    ...(r.item_count !== undefined ? { itemCount: num(r.item_count) } : {}),
    ...(r.done_points !== undefined ? { donePoints: num(r.done_points) } : {}),
    ...(r.committed_points !== undefined ? { committedPoints: num(r.committed_points) } : {}),
  }
}

export function mapItem(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: text(r.project_name),
    projectCode: text(r.project_code),
    sprintId: text(r.sprint_id),
    sprintName: text(r.sprint_name),
    type: r.type as 'story',
    title: r.title as string,
    description: text(r.description),
    acceptance: text(r.acceptance),
    priority: r.priority as 'should',
    points: num(r.points),
    status: r.status as 'backlog',
    assignee: text(r.assignee),
    position: num(r.position),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  }
}

export function mapDocument(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: text(r.project_name),
    phase: r.phase as 'planning',
    kind: r.kind as string,
    title: r.title as string,
    status: r.status as 'draft',
    owner: text(r.owner),
    body: (r.body as string) ?? '',
    signedOffAt: r.signed_off_at === null || r.signed_off_at === undefined ? null : Number(r.signed_off_at),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  }
}

export function mapRisk(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: text(r.project_name),
    title: r.title as string,
    kind: r.kind as 'risk',
    likelihood: num(r.likelihood, 3),
    impact: num(r.impact, 3),
    status: r.status as 'open',
    owner: text(r.owner),
    mitigation: text(r.mitigation),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  }
}

export function mapMeeting(r: Row) {
  return {
    id: r.id as string,
    projectId: r.project_id as string,
    projectName: text(r.project_name),
    kind: r.kind as 'status',
    title: r.title as string,
    heldAt: num(r.held_at),
    attendees: text(r.attendees),
    notes: text(r.notes),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  }
}

export function mapAttachment(r: Row) {
  return {
    id: r.id as string,
    name: r.name as string,
    size: num(r.size),
    mime: r.mime as string,
    projectId: text(r.project_id),
    documentId: text(r.document_id),
    createdAt: num(r.created_at),
  }
}

export const PROJECT_SELECT = `
  SELECT p.*, cl.name AS client_name,
    (SELECT COUNT(*) FROM items i WHERE i.project_id = p.id AND i.owner_sub = p.owner_sub AND i.status <> 'done') AS open_items,
    (SELECT COUNT(*) FROM items i WHERE i.project_id = p.id AND i.owner_sub = p.owner_sub AND i.status = 'done') AS done_items,
    (SELECT COUNT(*) FROM risks r WHERE r.project_id = p.id AND r.owner_sub = p.owner_sub AND r.status <> 'closed') AS open_risks,
    (SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.owner_sub = p.owner_sub AND d.status IN ('approved','signed')) AS docs_signed,
    (SELECT COUNT(*) FROM documents d WHERE d.project_id = p.id AND d.owner_sub = p.owner_sub) AS docs_total
  FROM projects p
  LEFT JOIN clients cl ON cl.id = p.client_id AND cl.owner_sub = p.owner_sub`

export const ITEM_SELECT = `
  SELECT i.*, p.name AS project_name, p.code AS project_code, s.name AS sprint_name
  FROM items i
  LEFT JOIN projects p ON p.id = i.project_id AND p.owner_sub = i.owner_sub
  LEFT JOIN sprints s ON s.id = i.sprint_id AND s.owner_sub = i.owner_sub`

export const DOCUMENT_SELECT = `
  SELECT d.*, p.name AS project_name
  FROM documents d
  LEFT JOIN projects p ON p.id = d.project_id AND p.owner_sub = d.owner_sub`

export const RISK_SELECT = `
  SELECT r.*, p.name AS project_name
  FROM risks r
  LEFT JOIN projects p ON p.id = r.project_id AND p.owner_sub = r.owner_sub`

export const MEETING_SELECT = `
  SELECT m.*, p.name AS project_name
  FROM meetings m
  LEFT JOIN projects p ON p.id = m.project_id AND p.owner_sub = m.owner_sub`

export const SPRINT_SELECT = `
  SELECT s.*,
    (SELECT COUNT(*) FROM items i WHERE i.sprint_id = s.id AND i.owner_sub = s.owner_sub) AS item_count,
    (SELECT COALESCE(SUM(points),0) FROM items i WHERE i.sprint_id = s.id AND i.owner_sub = s.owner_sub AND i.status = 'done') AS done_points,
    (SELECT COALESCE(SUM(points),0) FROM items i WHERE i.sprint_id = s.id AND i.owner_sub = s.owner_sub) AS committed_points
  FROM sprints s`

