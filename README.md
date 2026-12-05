# Delivery Studio

An agile delivery workspace for a software company and its clients. It follows
the whole engagement: discovery and contracting, initiation, planning, sprint
execution, release, governance and closure — including the documents each phase
asks for.

- **Projects** carry the phase, commercial model, budget and burn, health,
  client-side Product Owner and delivery lead.
- **Delivery board** is one backlog across projects, moving through Backlog,
  Ready, In progress, In review and Done. Sprints live inside each project with
  goals, capacity and completed points.
- **Documents** is the catalogue for all seven phases (SOW, MSA, NDA, charter,
  backlog, ADRs, DoR/DoD, UAT, runbook, status report, handover, SLA and so on).
  An admin chooses which documents gate a phase in Settings — the catalogue's
  own gate flags are only the default. The chosen gate documents must be signed
  off before a phase can close; everything else is a living document with a
  starting outline.
- **Risks & issues** is one register for the portfolio with likelihood × impact.
- **Ceremonies** logs kickoff, planning, reviews, retros, status and steering
  minutes against a project.
- **Clients** roll projects, contract value and recent documents up to the
  organisation that owns them.
- **Client portal** is the other side of the table. A client contact signs in to
  their own portal and sees only their engagements: progress, sprint dates,
  shared documents, open risks and ceremony minutes. Documents in review can be
  signed off there, which satisfies the phase gate. Clients can also upload
  files to a project, which the delivery team can download from the project's
  attachments.
- **Team and access** lives in Settings. Invite admins and delivery leads who act
  on the workspace, or client contacts pinned to one client. Every sign-in email
  is matched against the member list.
- **Audit trail** records each change with who made it, what happened and which
  project it belongs to. The project Activity tab reads from it.
- **Export** downloads a workspace or project bundle as JSON, plus CSV extracts
  of the project, backlog, document, risk and client registers.
- **Notifications** email the client's contacts when a document goes into review,
  the delivery team when a client signs it, and a person when they are added to
  the workspace.

It runs on a Node.js server with PostgreSQL and a self-hosted attachments
directory. The IT company creates accounts for internal users and client
contacts; every record is scoped to the signed-in workspace.

## Run it

```sh
npm install
npm run dev        # Vite on 5173 with the API on 3001
npm run build      # dist/client assets
npm start          # production Node server on 3001
npm test           # Vitest suite
```

Copy `.env.example` to `.env`, set `DATABASE_URL`, and replace
`SESSION_SECRET` with a random value of at least 32 characters. For `npm run
dev`, set `APP_ORIGIN=http://localhost:5173` so same-origin checks match Vite.
For `npm start`, set it to the app's origin (for local HTTP,
`http://localhost:3001`; production requires HTTPS and `NODE_ENV=production`).
Start PostgreSQL and the app.

The server exposes `GET /api/health` for liveness and `GET /api/ready` for
PostgreSQL readiness. A reverse proxy or process manager should use `/api/ready`
before routing traffic. The proxy must overwrite `X-Real-IP` with the connecting
client address; authentication throttling uses that header and falls back to a
shared bucket when it is absent.

Create the initial workspace owner before signing in (PowerShell):

```powershell
$env:ADMIN_PASSWORD = "a-long-unique-password"
npm run create-admin -- owner@example.com "Workspace Owner"
Remove-Item Env:ADMIN_PASSWORD
```

The owner can then provision internal and client-contact accounts from Settings.
Pass temporary passwords to users through a separate secure channel. If an
account holder loses access, an operator can revoke their sessions and set a
new temporary password with `npm run reset-password -- person@example.com`;
use `RESET_PASSWORD` as a one-time environment variable the same way as
`ADMIN_PASSWORD`.

## Notifications

Email is sent over SMTP by the Node server using Nodemailer
(`src/worker/smtp.ts`): implicit TLS on 465, STARTTLS on 587, or plain for a
local relay. Set the host and sender to turn it on:

```
SMTP_HOST=smtp.yourprovider.com
SMTP_PORT=587
SMTP_USER=notifications@yourdomain.com
SMTP_PASS=...
SMTP_FROM="Delivery Studio <notify@yourdomain.com>"
```

`SMTP_SECURE` overrides the transport (`on`, `starttls`, `off`); by default 465
uses implicit TLS and every other port negotiates STARTTLS. `SMTP_USER` and
`SMTP_PASS` are only needed when the server requires authentication. With
`SMTP_HOST` or `SMTP_FROM` missing, no email is sent; the portal's pending
sign-offs and the Activity trail still cover the workflow.

## Account security

Users can enroll an authenticator app with TOTP and receive one-time recovery
codes. TOTP secrets are encrypted using a key derived from `SESSION_SECRET`;
changing that secret requires users to enroll MFA again. Password recovery
links are emailed and expire after 30 minutes. Configure SMTP before enabling
these flows for production.

## GitHub, time and invoicing

GitHub is the only external service integration. Configure a GitHub App and set
`GITHUB_APP_ID`, `GITHUB_APP_SLUG`, and `GITHUB_APP_PRIVATE_KEY` in the server
environment. Grant read-only access to Metadata, Issues, Pull requests and
Checks, and set its callback URL to
`https://your-origin/api/github/callback`. Workspace users can link an
installation's repositories to projects, import issues, inspect pull requests
and checks, and manually refresh issue open/closed state. Comments are not
synced.

The Time & invoices workspace records hours and rates, then creates draft
invoices from selected billable time. Invoices can be issued in the app and
printed or saved as PDF from a browser. Each project carries its own currency
(GHS or USD), and its invoices, receipts and time rates follow that currency.
Tax is a manually entered rate per invoice and is not a jurisdictional tax
calculation. A paid invoice has a printable receipt in both the workspace and
the client portal.

## AI document import and preparation

A project can turn a PDF, text, Markdown, CSV or JSON file — or notes you paste — into a reviewed board import. A workspace owner or admin can configure OpenRouter under **Settings → Integrations**, including its API key and model ID. The key is encrypted before it is saved. Gemini is also supported through `GEMINI_API_KEY` and optional `GEMINI_MODEL`; `AI_PROVIDER`, `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` can instead be supplied by the server environment. Open a project, choose **Import doc**, then paste meeting minutes, an email thread or a requirements list, or upload a file or pick an existing project attachment. Review the proposed backlog items and risks; nothing is written until **Add selected** is pressed.

PDF preserves tables and page layout and is the recommended format. Word documents must be saved as PDF before upload. Files and pasted text are sent from the server to the selected provider; credentials never reach the browser. OpenRouter PDF parsing can incur usage charges, so check the provider's current pricing and data-use terms before sending client contracts. The import is a drafting aid: review every item against the source, and never treat a generated item as a signed or approved commitment.

The importer skips titles already on the project, starts every item in Backlog, and records the source page or section in the item description. Allow at least 90 seconds for `/api/ai/*` in the reverse proxy so a large PDF does not hit a gateway timeout while the provider is still reading it.

On the project Documents tab, **AI draft** completes an existing document template — charter, scope, SOW, test strategy and the rest of the catalogue — from the project record and an optional source PDF. The app's deterministic template remains the structure; the selected provider fills gaps only from the supplied material. The result is editable before saving, and only a document in **Draft** can be created or replaced. Approved and signed documents stay locked.

Meeting minutes and project documents with content also have **Follow-ups** actions. The selected provider extracts concrete actions, risks/issues and decisions into a review dialog. Selected actions and risks use the same duplicate-safe board import; selected decisions append to the project's draft Decision Log. If the Decision Log is in review, approved or signed, the actions and risks still apply and the decisions are reported as skipped.

## Payments (Paystack, GHS)

Invoices collect through Paystack in the invoice's currency (GHS or USD). Save
the keys in Settings → Payments, or set `PAYSTACK_SECRET_KEY` in the server
environment, which takes precedence. The secret key is encrypted at rest with a
key derived from `SESSION_SECRET`. Your Paystack account must be enabled for the
currency you are collecting.

Set the webhook URL in the Paystack dashboard to
`https://your-origin/api/payments/paystack` and enable the `charge.success`
event. Paystack signs each delivery with HMAC-SHA512 of the raw body in
`x-paystack-signature`; unsigned or mismatched calls are rejected. Settlement is
idempotent: the browser callback and the webhook both resolve the same payment
reference, and whichever arrives first marks the invoice paid, so a retry cannot
double-count it.

A client pays from the Invoices page in their portal. The delivery team can also
open the same checkout link from Time & invoices and send it to the client, or
mark an invoice paid for a bank transfer or cash received outside Paystack.
Only issued invoices can be paid; an invoice cannot be edited once issued.

## Renewal invoices

Renewal invoices are issued from a support or renewal agreement and billable the same way as any other invoice. They are created via the `POST /api/services/:id/invoice` endpoint (or manually from the Services page) and can be paid by the client from their portal or by the delivery team from Time & invoices. A scheduled job, `POST /api/jobs/renewals`, can automatically issue renewal invoices for every active agreement whose renewal date is due within the next two weeks. When Paystack is configured the client receives a checkout link; otherwise the team can email the Paystack authorization URL. Ensure the `RENEWALS_TOKEN` variable is set in your server environment and the token header `x-renewals-token` matches on cron calls.

## Dashboard and notifications

Overview adds recurring revenue: the normalised monthly value of every active
support and renewal agreement (MRR), the same value over a year (ARR), active
agreement counts, renewals due within 30 days, and the paid-revenue trend for
the last six months. The header bell lists documents waiting on a client
sign-off, renewals coming up, and issued invoices past their due date. The
client portal shows the client's own support and renewal agreements next to
their invoices.

## Reports and dunning

The Reports page (`/reports`) shows profitability by project (budget, spent,
billed, collected, cost, margin, billable hours and effective rate), billable
versus non-billable time by person, and invoice aging buckets. An issued
invoice can be reminded from Time & invoices; the reminder emails the client's
contacts and records `last_reminded_at`. Marking an invoice paid, or a
successful Paystack settlement, emails a payment receipt to the client. Time
entries move through draft → submitted → approved/rejected; only approved (or
draft) time is invoiced, approved time is locked, and a client-side timer can
create an entry on stop.

## Marketing and maintenance

Marketing and maintenance agreements are service agreements of kind `marketing`
or `maintenance`, shown on the Marketing & maintenance page. Each carries a
deliverable checklist (campaign, content, maintenance, reporting) with status
and due dates. When Paystack is configured, `POST /api/services/:id/subscribe`
creates a Paystack plan and stores its plan/subscription codes on the
agreement; recurring charges are settled by the Paystack webhook against the
renewal invoice for that cycle. Clients can download their project files from
the portal, and document sign-offs record the signing IP and user agent as
evidence.

## Backups and email health alerts

Backups include a PostgreSQL custom-format dump and the complete attachments
directory. Both files are encrypted with AES-256-GCM before upload to R2;
generate `BACKUP_ENCRYPTION_KEY` with `openssl rand -base64 32` and keep it
separate from the VPS and R2 credentials. Configure `BACKUP_R2_ENDPOINT`,
`BACKUP_R2_BUCKET`, `BACKUP_R2_ACCESS_KEY_ID`, and
`BACKUP_R2_SECRET_ACCESS_KEY`. The R2 endpoint must use HTTPS. The retention
period is configurable in Settings and is applied when a backup runs.

Install the PostgreSQL client tools (`pg_dump` and `pg_restore`) and `tar` on
the server. From the project directory, `npm run backup` creates and uploads
the encrypted backup set; schedule it with aaPanel cron or system cron. For
example:

```cron
0 2 * * * cd /www/server/delivery-studio && npm run backup >> /var/log/delivery-studio-backup.log 2>&1
*/5 * * * * cd /www/server/delivery-studio && npm run monitor >> /var/log/delivery-studio-monitor.log 2>&1
30 6 * * * curl -fsS -X POST -H "x-renewals-token: $RENEWALS_TOKEN" https://your-origin/api/jobs/renewals >> /var/log/delivery-studio-renewals.log 2>&1
```

Set `MONITOR_ALERT_EMAIL` and configure SMTP for email alerts. The monitor
checks `/api/health` and `/api/ready`, sends mail on status transitions, and
stores its state in `storage/monitor-state.json` by default. Keep the monitor
state file persistent and writable by the app account.

To restore, use an empty PostgreSQL database and empty attachment directory;
restore never overwrites populated targets. Set `RESTORE_DATABASE_URL`,
`RESTORE_ATTACHMENTS_DIR`, and `BACKUP_SET` (the timestamp folder under
`delivery-studio/` in R2), then deliberately confirm:

```sh
RESTORE_CONFIRM=RESTORE_TO_EMPTY_TARGET npm run restore-backup
```

The restore process needs the same R2 credentials and `BACKUP_ENCRYPTION_KEY`
as backup. Practice restores on isolated targets and validate the app before
switching production traffic.

## Deploy on aaPanel (without Docker)

Run the app as a private Node service using aaPanel's Node.js app manager or
PM2. PostgreSQL should listen only on localhost or a private network; never
open port 5432 to the internet.

1. Install Node.js 22 and PostgreSQL in aaPanel. Create a database and a
   dedicated database user with access only to that database.
2. Upload the project outside the public web root, for example to
   `/www/server/delivery-studio`. In that directory run:

   ```sh
   npm ci
   npm run typecheck
   npm test
   npm run build
   ```

3. Copy `.env.example` to `.env`, set `NODE_ENV=production`,
   `HOST=127.0.0.1`, and configure `PORT=3001`. Set `DATABASE_URL` to the
   aaPanel PostgreSQL credentials (URL-encode special characters in the
   password), `SESSION_SECRET` to the output of `openssl rand -base64 48`,
   and `APP_ORIGIN` to the public HTTPS origin, for example
   `https://delivery.example.com` (no path). Set `ATTACHMENTS_DIR` to a
   persistent path outside the web root, writable by the app process, for
   example `/www/server/delivery-studio-data/files`. Use `PGSSL=true` only
   when PostgreSQL has a trusted TLS certificate; loopback PostgreSQL can use
   `PGSSL=false`.

   Restrict `.env` permissions to the app account (`chmod 600 .env`). Do not
   commit it or put it in a public directory.
4. Create the first owner account. In an SSH shell, run `read -s
   ADMIN_PASSWORD`, enter a unique temporary password, then:

   ```sh
   export ADMIN_PASSWORD
   npm run create-admin -- owner@example.com "Workspace Owner"
   unset ADMIN_PASSWORD
   ```

   The owner must change the temporary password at first sign-in. New accounts
   provisioned by the owner must also change their temporary password before
   using the workspace.
5. In aaPanel's Node app manager, set the project directory, startup command
   `npm start`, and port `3001`. Keep the app bound to `127.0.0.1`; configure
   aaPanel's Nginx reverse proxy for the public site, enable HTTPS, and set
   `client_max_body_size 12m` for the 10 MB attachment limit.
6. Permit public inbound traffic only on SSH and HTTP/HTTPS as needed. Do not
   expose the Node port, PostgreSQL port, `.env`, or attachment directory.
   Monitor app logs and check `/api/health` (process liveness) and `/api/ready`
   (PostgreSQL/schema readiness).
7. Configure R2 backups, alert email and scheduled jobs as described above.
   Test restoring both PostgreSQL and `ATTACHMENTS_DIR` before go-live and
   after changing backup procedures. Take a backup before app updates; schema
   migrations run automatically when the server starts.

To update, stop or restart the app through aaPanel, deploy the new version,
repeat validation/build, and start the app. Keep the prior release and a
restorable database/files backup until the new version is verified.

New workspaces start empty by default. Set `SEED_DEMO_DATA=true` only when
sample engagements are wanted.

## Where things are

- `src/worker/` is the Hono API. `db.ts` owns the PostgreSQL schema, `seed.ts`
  the sample portfolio, `docs.ts` the document templates, `auth.ts` password
  and session authentication, `routes/*` the endpoints.
- `src/shared/types.ts` holds the contract: phases, the document catalogue and
  every record type.
- `src/app/` is the React app. `components/ui.tsx` holds the primitives;
  `components/records.tsx` the document drawer, phase checklist and attachments;
  `components/board.tsx` the drag-and-drop delivery board; `pages/*` the screens;
  `lib/api.ts` the data hooks (TanStack Query).

## Security notes

Every protected `/api/*` route requires a signed-in user and scopes queries by
`owner_sub`. Mutations, including login, must be same-origin
(`isSameOriginRequest`). Attachments are addressed by database row and stored
under the configured self-hosted directory. Personalised responses are
`Cache-Control: private, no-store`.

Access is resolved once per request (`src/worker/access.ts`). Internal roles
(owner, admin, delivery) work on the workspace owner's data; a client account is
confined to `/api/portal/*` and `/api/me`, with the one permitted mutation being
sign-off of a document that is in review and belongs to their own client.

