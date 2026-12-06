# Application guide

Detailed setup, account permissions, inventory rules and API reference. For a project overview and screenshots, see the [README](../README.md).

## Start development

Requires Node.js 22.13 or newer. Run commands from the project root:

```sh
npm ci
npm run admin:create
npm start
```

`admin:create` asks for the initial administrator's name, email and a hidden, non-empty password (maximum 128 characters). It only works before an administrator exists. There are no default credentials. Student/teacher self-registration requires staff approval; administrator and manager roles cannot be self-assigned. On an existing installation, create the admin once and subsequently use `npm start`.

Open **http://localhost:3000** and sign in.

### Accounts and registration

1. The initial admin is created with `npm run admin:create`.
2. In **Accounts**, the admin selects **Create manager** and enters the manager's first name, last name, email and password. The account is active immediately. Share these credentials directly with the manager.
3. A student or teacher selects **Create an account**, chooses the student/teacher profile, enters first name, last name, email and a password, and submits the registration.
4. The account stays **pending** until a manager (or admin) selects **Review registration**, verifies the identity and explicitly confirms the approved role (student or teacher). Staff can correct the requested profile during approval. Refusing requires a reason shown on the account-status screen.

Pending and refused students and teachers can sign in to check their registration status and sign out, but cannot access inventory, loans or other protected functions. They can select **Check status** after the manager has reviewed the account. A manager can reconsider a refused registration and approve it.

Managers can activate/deactivate approved students and teachers; admins can also manage managers. Deactivation invalidates sessions and cancels pending requests and uncollected reservations, while preserving loan history. Rejected/pending registrations must go through the review action rather than the activate button. Existing active accounts remain active during migration.

**Delete** in Accounts removes a non-admin account from account lists and permanently revokes its access. Admins can delete managers, students and teachers; managers can delete students and teachers. Neither the initial admin nor your own account can be deleted. Outstanding borrowed units must first be accounted for through returns. Pending requests and approved reservations are cancelled atomically, reserved stock is released, and all sessions are invalidated. Account identities and loan/audit records remain archived for traceability; deletion cannot be undone through Activate or registration review. After deletion, the email can be reused to register a new account or create a new manager. The new account receives a distinct ID and does not inherit the deleted account’s loans, sessions or permissions. Previous records retain the original identity and email for traceability. Duplicate emails remain blocked for all non-deleted accounts, including pending, rejected and deactivated accounts.

The initial admin cannot be deactivated. Sessions expire after 12 hours and use HttpOnly cookies, server-side storage and CSRF verification. Login and registration endpoints limit repeated attempts. The previous invitation workflow has been replaced; old invitation links no longer activate accounts.

### Personal profile

Every active role has a **My profile** tab to update first/last names and change their own password. Email, role and account status are not editable there. Pending/rejected users can open **My profile** from their status screen without gaining inventory access. Changes to names update the displayed full name; existing teacher-session details remain historical snapshots.

Changing the password requires the current password and a matching confirmation. Passwords remain non-empty with a maximum of 128 characters. The current session stays signed in; all other sessions for that account are revoked. Password hashes and password text are never returned or recorded in the activity log. Profile/password changes record only the account and non-sensitive change details.

## Equipment and quantities

- Track total, available, reserved, borrowed, maintenance and missing units per product.
- **Modifier** lets managers and admins edit lot, article number, designation, category, serial number and observations. It records the before/after values and actor in the activity log, while preserving quantities, requests and history.
- Enter a separate quantity-1 record for each serial-numbered device. Duplicate serials are rejected for new equipment.
- Adjust stock or record repairs with a required explanation.
- **Delete** in each inventory row removes the product from the active inventory after a confirmation dialog. Internally it is archived so stock records and loan history are retained. The action is available to admins and managers and is disabled while units are reserved or borrowed; the API also enforces this restriction.
- Search by name, lot, article reference or serial number; filter by category and availability; sort and export CSV.

Existing equipment and status history are retained during the automatic database migration. Existing records start at **one unit per record**, because the source inventory has no reliable quantities; managers should verify the physical counts. Legacy maintenance/out-of-service statuses become maintenance/missing stock. Legacy in-use stock is marked unavailable until a manager reconciles it; no fictitious student loans are created.

Lot and article references are populated once from the CSV for existing products whose names match. Missing references stay empty. Lot/article references remain editable and optional; duplicates show an advisory warning without blocking legitimate paper groupings. Each equipment record is identified by its own immutable internal ID. Later manual changes, including clearing a reference, are not overwritten on restart. P and C are not used. Equipment belongs to the same laboratory, so no per-product location is stored or requested.

### Categories and stock verification

Admins and managers can add, rename or delete categories through **Manage categories** in Inventory. Renaming updates all affected equipment, including archived records. Deleting an empty category requires confirmation; deleting a category in use requires selecting another existing category. All its equipment, including archived records, is then reassigned atomically; stock and loan history are preserved. Students cannot change categories. Names must be unique (ignoring ASCII case). Existing categories remain available; the initial list also includes Sensors, Boards and microcontrollers, Communication, Electronic components, Cables, Tools and 3D printing. Custom category names are kept as entered in both interface languages.

Existing quantities are marked **Stock to verify**: the legacy default of one unit is not a confirmed physical count. A manual stock adjustment confirms the count; newly entered equipment has a verified quantity. The existing allocation rules still use recorded quantities, so managers must verify counts before approving loans. No handwritten count or `***` value from the photographs is imported automatically.

The source CSV now assigns all 178 photographed products to 16 equipment types. These categories are inferred from the designations; the paper sheets do not explicitly define categories. Preview the classification with `npm run inventory:classify`; apply it explicitly with `npm run inventory:classify -- --apply`. Applying creates a database backup, matches existing records by exact designation, updates only their category and modification time, removes unused categories, and records the operation. It does not import products or change stock, paper references or loans. Unmatched records keep their current category and are reported for manual review. Classification is never reapplied automatically at startup.

### Teaching-session loans

In **Loans & requests**, a manager/admin can select **Teaching loan** and record the teacher and module, plus optional academic year, semester, programme, level, sheet reference and planned collection date. This manual entry does not create a teacher account or attach the loan to a teacher login. The staff member remains the creator of the request; the teacher is displayed as borrower. These loans start pending and require explicit approval and physical handover, with the same stock checks, reservation expiry and condition-based returns. Student unit caps apply to student loans only.

An approved **teacher** has an inventory and personal requests workspace. The teacher submits their own session request with module, programme, level, planned collection, expected return, purpose and quantities; academic year, semester and sheet number are optional. The borrower identity comes from the signed-in account and cannot be overridden by the request body. Teacher requests remain pending until a manager/admin approves them, then require explicit physical handover. Teachers can cancel their own pending/approved requests but cannot approve, hand over, record returns or manage inventory/accounts. They cannot read other borrowers’ requests or internal staff activity.

Teacher session requests do not use the student quantity cap. Overdue loans, unresolved missing incidents and account deactivation still block further requests/collection. Reservation expiry and return-condition rules are shared with student loans.

### Student TP, project and PFE requests

The student request form records **Practical work (TP)**, **Project**, or **Final-year project (PFE)**, with a required module/project reference, purpose, quantities and expected return. This context appears in request details and the printable sheet. Existing requests remain unchanged; older API clients that omit study context are still accepted, while supplied study context is validated.

**Details → Print sheet** provides a printable handover/return record with the session details, paper references, requested/handed-over/returned/missing quantities and signature spaces. Total stock on the sheet is the current verified total, not a historical snapshot. Unknown totals are printed as **To verify**. Missing units are accounted for separately from units physically returned. Signing on paper does not change application status.

The [source CSV](../database/inventaire_laboratoire_photos.csv) contains 178 products already imported into the local inventory. It is not reimported at startup. Database files are excluded from Git, so a fresh checkout starts empty.

## Borrowing workflow

```text
Student request -> Pending -> Manager approval -> Reserved
                                      |
                               Physical handover
                                      |
                                   Borrowed
                                      |
                          Partial or complete returns
                                      |
                                   Completed
```

- Pending requests do not reserve or reduce available stock.
- Approval rechecks student eligibility and stock inside a database transaction, then reserves the requested units.
- Handover records actual collection; only then do units become borrowed.
- Approved reservations expire after the configured collection deadline (48 hours by default, or the due date if sooner). Expiry is checked on requests and every minute while the server runs.
- Students can cancel their own pending/approved requests. Managers can approve, reject, cancel and confirm handovers. Rejection requires a reason.
- Returns record **Good**, **Damaged** and **Missing** quantities plus a note. Damaged units enter maintenance automatically. Good units become available. Notes are mandatory for damage/loss.
- Units not yet returned remain borrowed; partial returns do not close a loan prematurely.
- Missing units stay unavailable. A manager must explicitly resolve the missing-equipment incident to clear the student's borrowing restriction; finding equipment also requires a stock adjustment.

### Borrowing rules

The admin configures the unit limit and collection deadline. The default limit is **5 units across all active loans and approved reservations**. Students with overdue units or unresolved missing-equipment incidents cannot submit new requests or collect additional equipment. Returns remain allowed. Lowering the limit does not cancel existing loans.

Requests can contain multiple products and one expected return deadline. This version supports immediate reservation after approval; scheduling availability for future date ranges is not implemented.

## Roles

| Role | Access |
| --- | --- |
| Admin | All management functions, manager account creation, student/teacher registration approval, accounts and borrowing rules |
| Manager | Inventory, stock adjustments, student/teacher registration approval, loan approvals, handovers, returns, maintenance and dashboards |
| Student | Inventory, own TP/project/PFE requests, loans, deadlines, returns history and borrowing allowance |
| Teacher | Inventory, own session requests, loans, deadlines and returns history |

Permissions are enforced by the API, not only by hiding interface controls. Important stock, account and loan actions record the actor, time and details in an activity log. Admins can view all activity. Managers see only activity performed by students and teachers. Students and teachers have no access to the internal activity log or staff action history; they still see their own loan status and return quantities. These restrictions apply to API responses as well as the interface.

## Dashboard

Managers and admins see available/reserved/borrowed units, maintenance, missing units, pending requests and overdue loans. Charts show the most-borrowed products by units actually handed out, stock distribution and historical overdue loan counts over the last 30 days (UTC). Historical counts use handover and return events rather than today's loan status.

## Configuration

Optionally copy `.env.example` to `.env` (`Copy-Item .env.example .env` in PowerShell).

| Variable | Default | Purpose |
| --- | --- | --- |
| PORT | 3000 | Web server port |
| HOST | 0.0.0.0 | Listening address; the example configuration uses localhost |
| SQLITE_PATH | data/labinventory.db | Persistent inventory and account database |
| BACKUP_DIR | backups folder next to database | Local SQLite snapshots |
| COOKIE_SECURE | false | Set true when serving through HTTPS |

The root `.env` is loaded at startup. Existing environment variables take precedence. Relative paths are resolved from the working directory.

## Backups and existing data

A consistent SQLite snapshot is created before startup when the latest local snapshot is older than 24 hours, and daily while the server is running. On the first start of this version, this preserves the pre-migration inventory. To make an additional snapshot:

```sh
npm run db:backup
```

Keep backups outside version control. They include account records and password hashes, so protect them like the database. Local snapshots do not replace off-server backups; configure those and a retention policy before production use. Stop the application before restoring a snapshot and preserve the existing database and WAL files first.

## Project structure

```text
frontend/
  index.html                 Application shell
  public/app.css             Existing interface styles and new role screens
  public/app.js              Browser interactions
  public/logos/              Logos and favicons
backend/
  server.js                  Express API and authorization
  admin-create.js            One-time admin setup
  lib/                       Validation, password security and backup helpers
  test/                      API, rules, migration and persistence tests
database/
  schema.sql                 SQLite schema
  migrations.js              Additive migration and initial CSV references
  sqlite-repository.js       Database connection and existing data access
  management-repository.js   Accounts, stock, requests, returns and reporting
  inventaire_laboratoire_photos.csv
deployment/                Existing AWS deployment configuration and guide
data/                      Local database/backups; ignored by Git
```

## API overview

All application routes use `/api`. Requests and responses use JSON; writes require the session's `X-CSRF-Token`.

| Routes | Purpose |
| --- | --- |
| GET /health | Process and database health |
| GET /session, POST /login, POST /logout | Authentication |
| PATCH /profile | Update your own first/last names (including pending/rejected accounts) |
| PATCH /profile/password | Change your own password after verification; revoke other sessions |
| POST /register | Student/teacher registration; creates a pending account |
| POST /users/managers | Admin creates a manager account |
| GET /users, PATCH /users/:id | Account list and activation/deactivation |
| DELETE /users/:id | Admin deletes a non-admin account; manager deletes student/teacher accounts; borrowed units block deletion |
| POST /users/:id/review | Manager/admin reviews a student/teacher registration and confirms its role |
| GET/POST /equipment, PATCH/DELETE /equipment/:id | Stock, adjustments and archiving |
| PATCH /equipment/:id/details | Edit product attributes without changing stock |
| GET/POST /requests | Own requests for students/teachers; all requests for staff |
| POST /requests/:id/action | Approve, reject, cancel or hand over |
| POST /requests/:id/returns | Partial/full returns with conditions |
| POST /returns/:id/resolve | Resolve a missing-equipment incident |
| GET /allowance | Student borrowing eligibility |
| GET/PATCH /settings | View rules; admin updates |
| GET /dashboard, GET /audit | Manager reporting and activity |

## Tests

```sh
npm test
```

Tests cover permissions, CSRF, student registration and approval, product editing, stock allocation, concurrent approvals, return conditions, overdue restrictions, limits, reservation expiry, rollback, legacy migration, backups and persistence. They use isolated databases. Account creation, student registration/refusal/approval and equipment editing are also checked in a browser during development.

## Deployment status

The current version is deployed on AWS at **https://it-lab.hassanouammou.com** (release `20261205T225206`). The existing production inventory was migrated in place and backed up; all 179 equipment records were preserved and 178 source products were classified into 16 categories. The existing local administrator was copied with the same credentials. Other local accounts and local loan data were not copied.

The release passed 35 tests on the server, authenticated API checks and public browser checks. See the [deployment guide](../deployment/README.md) for service paths and the rollback backup. Nginx serves HTTPS with a Let’s Encrypt certificate and redirects HTTP requests, including the previous IP URL, to the domain. Certificate renewal is scheduled automatically, and session cookies are marked Secure.
