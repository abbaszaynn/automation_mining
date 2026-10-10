# Durr & Zircon Operations Platform

The internal platform that runs the group's daily work, built from
`Digital_Operations_Platform_Proposal.pdf`. One secure system, hosted in
Pakistan, where every government letter and every deadline has an owner, every
investor enquiry is followed up, every record is filed, and the CEO sees the
state of the group in under two minutes.

## What's in Release 1

| Module | What it does |
|---|---|
| **Command center** | A plain-language morning brief, decisions waiting for the CEO, a 30-day deadline horizon, company-by-company performance, the investor pipeline, lease renewals and recently completed work. "Ask" box answers questions like *What is pending with the Mines Department?* |
| **Correspondence** | Photograph or upload a letter. OCR (English + Urdu) and an on-server reader pull out the authority, reference, date, required actions and deadlines. An admin confirms with one click and tasks are created. |
| **Deadlines** | Every task has an owner, due date and proof of completion. Reminders 7, 3 and 1 day before; once overdue it escalates to the department head, then to the CEO. Closing a task needs proof and tells the CEO what was done, by whom and when. Excel export. |
| **Leads & investors** | Website investor-desk and contact forms feed in automatically (and still reach the email inbox). Repeat enquiries merge, every lead gets a transparent 0–100 score, an owner and a one-business-day reply deadline. Pipeline board from New to Won. |
| **Investor data room** | Share a vault document through an expiring, view-limited link. Every PDF page is watermarked with the investor's name. Restricted documents need CEO approval first. Views are logged and the owner is told on first open. |
| **Leases & licences** | Satellite map with the surveyed boundaries of all ten concessions, the register, and automatic renewal (90 days before expiry) and annual-fee deadlines. Excel import of the existing register. |
| **Document vault** | AES-256 encrypted at rest, versioned, searchable inside scanned text, four access levels. Every view and download is logged. |
| **Website admin** | Edit gbmines.com news, gallery, documents and FAQ (leadership, announcements and contact details are stored and versioned, with website wiring as the next step). Draft, publish, schedule, take offline and restore any version. Publishing refreshes the live site within seconds. |
| **Approvals** | One-tap approve/reject; approving runs the next step automatically. |
| **People, audit, settings** | Individual accounts, mandatory two-factor, roles scoped by company and enforced in the database, same-day removal of leavers, tamper-evident audit trail with integrity check, and an editable statutory compliance calendar (SECP, FBR). |

Notifications go to the in-app bell, email and WhatsApp (summary and link only,
never documents or figures), plus an optional daily brief at a time each person
chooses.

## Run it locally

Requirements: Node 20+. Nothing else: the database is a real PostgreSQL server
started from npm.

```bash
npm install
npm run dev
```

The first run creates the database, applies migrations and loads data: real
companies, concessions, boundaries and website content, plus clearly-flagged
demo people, letters and leads. Open http://localhost:9100. Demo sign-ins and
the website API key are written to `.data/demo-credentials.txt`. Every account
must set up an authenticator app on first sign-in.

| Command | Purpose |
|---|---|
| `npm run dev` | Database + web app + automation worker |
| `npm run db:reset` | Wipe and reload demo data (development only) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build |

## Production

Docker Compose stack for a Linux server in Pakistan: PostgreSQL, web app,
worker, Caddy (automatic HTTPS), daily encrypted backups to a second site, and
optional Ollama (letter-reading model) and n8n. See
[docs/operations.md](docs/operations.md).

Low-cost cloud alternative: Supabase Postgres + Cloudflare R2 + an Oracle
Always Free VM behind Cloudflare. See
[docs/cloud-deployment.md](docs/cloud-deployment.md).

## Documentation

- [User guide](docs/user-guide.md): how each role uses the platform day to day
- [Operations](docs/operations.md): deploy, configure, back up, restore, WhatsApp, AI
- [Cloud deployment](docs/cloud-deployment.md): Supabase + Cloudflare R2 + Oracle VM
- [Website integration](docs/website-integration.md): how gbmines.com connects
- [Security](docs/security.md): every control in the proposal, and how it is met

## Architecture

```
gbmines.com (Vercel) ──leads──▶  /api/public/v1/leads   ┐
        ▲                                                │  Next.js 15 web app
        └──content (ISR + instant refresh)── /content    │  PostgreSQL 16 + row-level security
                                                         │  Worker: reminders, escalation, calendar,
Staff browsers / phones ── HTTPS ── Caddy ───────────────┤          digests, letter reading, outbox
Investors ── /dr/<token> (expiring, watermarked) ────────┘  Encrypted file vault · Ollama (optional)
                                                             └─▶ Email · WhatsApp Business API
```

- `db/migrations`: SQL schema, row-level-security policies, audit hash chain
- `src/server`: auth, database context, services, worker, AI reader
- `src/app`: pages, server actions, public API
- `scripts`: dev database, migrations, seed, production setup
