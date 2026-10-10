# Security controls

Mapped to section 7 of the proposal.

| Proposal requirement | How it is met | Where |
|---|---|---|
| Individual accounts with two-factor; no shared passwords | Personal accounts only. TOTP two-factor is mandatory before any page opens; 10 single-use recovery codes stored as hashes. Argon2id password hashing. 5 wrong passwords lock the account for 15 minutes; 25 failures from one network block it. Admin-created accounts get a one-time password and must choose their own. | `src/server/auth/*` |
| Access by role, scoped by company and department, **enforced in the database** | PostgreSQL row-level security on every business table. The app connects as a role that owns nothing and cannot bypass RLS; each request sets the user, role and allowed companies inside its transaction. Staff and website editors see only their own tasks; leads are visible only to sales-side roles; restricted documents only to the CEO and administrators. | `db/migrations/0001_core.sql`, `0005_*.sql`, `src/server/db.ts` |
| Encryption in transit and at rest | HTTPS everywhere (Caddy, HSTS). Vault files and two-factor secrets are AES-256-GCM encrypted by the app with keys derived from `APP_SECRET`. Database and backups: full-disk encryption on the server plus encrypted backup archives. Cloud stack: Supabase and R2 encrypt at rest; vault files are encrypted by the app before upload; database connections require TLS. | `src/server/auth/crypto.ts`, `src/server/storage.ts`, `deploy/` |
| Tamper-evident audit trail of who viewed, changed or approved | Every sign-in, view, download, change, approval, export and data-room open is appended to `audit_log`. Each row's SHA-256 covers the previous row's hash. The app can only insert, and only through a database function, with no update or delete rights. The Audit page re-verifies the whole chain on every visit; the CSV export includes the hashes. | `audit_append`, `audit_verify` |
| Daily backups to a second Pakistani location, restore test each quarter | `backup` service: encrypted `pg_dump` + vault archive daily, 30-day retention, rsync to `BACKUP_REMOTE`. Restore procedure in operations.md. Cloud stack: nightly encrypted dump and vault copy to a separate R2 bucket (cloud-deployment.md). | `deploy/backup.sh`, `deploy/backup-cloud.sh` |
| Access removed the same day someone leaves | Disable signs the person out of every device immediately and unassigns their open work. | People & access |
| Registered phones that can be wiped | Sessions are listed per person and can be ended centrally; no company data is cached on phones by the web app. A managed mobile app (Phase 3) will add device registration and remote wipe. | Account page |
| AI processing on the group's own server | OCR (Tesseract) and the reading model (Ollama) run on the server. No document is sent to an outside AI service. Without a model, a built-in rule reader is used. | `src/server/ai/reader.ts` |
| WhatsApp carries summary and link only | WhatsApp messages contain a title, a one-line summary and a link that needs a platform sign-in. Never attachments or financial figures. | `src/server/worker/delivery.ts` |

## Additional hardening

- Strict Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, no
  referrer leakage, `poweredBy` header off.
- Uploads checked by file signature, not only by the browser's claimed type;
  25 MB limit; previews served sandboxed.
- Public surface limited to `/api/public/*` (API-key protected, rate-limited,
  honeypot) and `/dr/*` (random 192-bit tokens stored as hashes, expiry, view
  limit, revocable). The Caddyfile includes an optional office/VPN allow-list
  for everything else.
- Server actions validate every input with Zod and re-check permission
  server-side; unexpected errors are logged without leaking details.
- Session cookies: `HttpOnly`, `SameSite=Lax`, `Secure` and the `__Host-`
  prefix in production; 12-hour idle and 7-day absolute expiry; the token is
  rotated after two-factor.
- Spreadsheet-formula injection is neutralised in CSV exports.
- Hosted database (Supabase): the Data API roles (`anon`, `authenticated`,
  `service_role`) have no privileges on the app's schema, functions can be
  executed only by the application role, and the Data API itself is switched
  off (`0006_supabase_hardening.sql`, cloud-deployment.md).
- Cloud stack: the server accepts connections only from Cloudflare's ranges, so
  its address stays hidden and `CF-Connecting-IP` can be trusted for sign-in
  throttling and the audit trail (`deploy/Caddyfile.cloud`, `TRUST_CLOUDFLARE`).
