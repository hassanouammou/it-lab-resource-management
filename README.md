<p align="center">
  <img src="frontend/public/logos/logo.svg" alt="IT Lab Resource Management" width="420">
</p>

# IT Lab Resource Management

Equipment inventory and borrowing management for the **IT Centre of Excellence at the Faculty of Sciences, Agadir**. Students request equipment for practical work, projects and final-year projects; teachers prepare requests for teaching sessions. Managers approve requests, confirm collection and record returns.

[Open the application](https://it-lab.hassanouammou.com) · [Application guide](docs/user-guide.md) · [Deployment guide](deployment/README.md)

## Screenshots

Actual application screens in French, using a separate demonstration database. Names, accounts, quantities and loans shown below are sample data.

### Equipment inventory

Search equipment, filter categories, check quantities and manage product details.

![Equipment inventory with category filters, stock quantities and editing actions](docs/screenshots/inventory.png)

### Loans and requests

Review pending requests, confirm physical handover and record returns.

![Manager workspace showing pending, approved and borrowed requests](docs/screenshots/requests.png)

### Manager dashboard

Follow available, reserved and borrowed stock, popular equipment and overdue loans.

![Manager dashboard with stock distribution and borrowing charts](docs/screenshots/dashboard.png)

## Features

- **Equipment and categories:** create, edit and delete products and categories; track lot, article reference, serial number and observations; search, filter and export CSV.
- **Stock quantities:** track available, reserved, borrowed, maintenance and missing units. Adjust counts with an explanation and mark legacy stock for verification.
- **Controlled accounts:** the admin creates managers; students and teachers register, then wait for staff to verify their identity and approve their role.
- **Borrowing:** multi-product requests, approval, collection deadlines, physical handover, partial returns and printable handover/return sheets.
- **Return conditions:** good units become available, damaged units enter maintenance, and missing units require incident resolution.
- **Personal profiles:** update first/last names and change passwords.
- **Reporting:** stock and borrowing dashboards, overdue tracking and activity visibility based on role.
- **Interface:** French/English, light/dark themes and responsive layouts.

### Roles

| Role | Main responsibilities |
| --- | --- |
| Admin | All management functions, manager accounts and borrowing rules |
| Manager | Equipment, categories, student/teacher account approval, requests, handovers and returns |
| Student | Browse inventory and manage their own TP, project or PFE requests |
| Teacher | Browse inventory and manage their own teaching-session requests |

Permissions are enforced by the API. Admins can view all internal activity; managers see activity performed by students and teachers. Students and teachers can access their own loans, but cannot read the internal activity log.

## Run locally

Requires **Node.js 22.13 or newer** and npm. Production runs Node.js 24.

```sh
npm ci
npm run admin:create
npm start
```

Open **http://localhost:3000**. The same server serves the frontend and API; no separate frontend process is needed.

`admin:create` prompts for the initial administrator's name, email and password. Run it only once per database. There are no default credentials. For an existing installation, use `npm start` directly.

The SQLite database is created automatically at `data/labinventory.db`. Database files and accounts are **not included in Git**: a fresh checkout starts with an empty inventory. The [source CSV](database/inventaire_laboratoire_photos.csv) documents 178 photographed products, but is not imported automatically.

### Configuration

Optionally copy `.env.example` to `.env`:

```powershell
Copy-Item .env.example .env
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `HOST` | `0.0.0.0` | Listening address; `.env.example` uses `127.0.0.1` |
| `SQLITE_PATH` | `data/labinventory.db` | Persistent SQLite database |
| `BACKUP_DIR` | Backups folder next to the database | SQLite snapshots |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |

## How borrowing works

```text
Request → Pending → Manager approval → Reserved → Physical handover → Borrowed → Returns
```

Pending requests do not reserve stock. Approval checks availability and eligibility inside a transaction; physical handover confirms that the borrower collected the equipment. Reservations expire if not collected within the deadline.

The default student limit is **5 units**, including approved reservations. Overdue loans and unresolved missing-equipment incidents block additional requests and collection. Teachers do not use the student quantity cap. Partial returns record good, damaged and missing quantities separately.

Deleting equipment or accounts preserves historical records through archiving. Allocated equipment and accounts with outstanding borrowed units cannot be deleted. A deleted account's email can be reused for a separate new account.

See the [application guide](docs/user-guide.md) for detailed rules, account management, stock verification and the API reference.

## Technology and structure

**Frontend:** HTML, CSS and JavaScript. **Backend:** Node.js and Express. **Database:** SQLite through `node:sqlite`. **Hosting:** AWS EC2, Nginx, systemd and Let's Encrypt HTTPS.

```text
frontend/       Application shell, styles, browser logic, translations and logos
backend/        Express API, authorization, CLI tools and tests
database/       SQLite schema, migrations, repositories and source inventory CSV
deployment/     Nginx/systemd configuration and deployment instructions
docs/           Application guide and screenshots
data/           Local database and backups (ignored by Git)
```

## Checks and maintenance

```sh
npm test                              # 35 automated tests using isolated databases
npm run db:backup                     # Create a consistent SQLite snapshot
npm run inventory:classify            # Preview source-based category classification
npm run inventory:classify -- --apply # Back up, classify matching products and clean unused categories
```

Tests cover permissions, registration, profiles, stock allocation, borrowing rules, returns, category management, account deletion, migrations, backups and persistence. Classification updates matching equipment categories; it does not import products or change quantities.

The server creates a backup before startup when the latest snapshot is older than 24 hours, and daily while running. Protect snapshots like the database and keep an additional copy outside the server.

## Deployment

The application is hosted at **https://it-lab.hassanouammou.com**. Nginx redirects HTTP to HTTPS; session cookies are marked Secure and the Let's Encrypt certificate renews automatically.

See the [deployment guide](deployment/README.md) for service commands, persistent data paths, updates, certificate renewal and rollback.
