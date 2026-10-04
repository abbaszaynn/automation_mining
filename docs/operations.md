# Operations runbook

## 1. Server

- Ubuntu 24.04 LTS, 4 vCPU / 16 GB RAM / 200 GB SSD to start (8 vCPU / 32 GB and
  a GPU if you run the letter-reading model on the same machine).
- In a Pakistani data centre or the head office, per the proposal. **Turn on
  full-disk encryption (LUKS)** at install so the database is encrypted at
  rest as well as the vault files.
- A second machine or NAS in another Pakistani location for backups.
- DNS: `ops.gbmines.com` → the server's public IP. Ports 80 and 443 open, nothing else.

## 2. First deployment

```bash
git clone <repo> /srv/dz-ops && cd /srv/dz-ops
cp deploy/.env.production.example deploy/.env && chmod 600 deploy/.env
# Fill every secret:  openssl rand -hex 32
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/.env run --rm migrate \
  npx tsx scripts/setup-production.ts you@gbmines.com "Your Name"
docker compose -f deploy/docker-compose.yml --env-file deploy/.env run --rm migrate cat .data/first-admin.txt
```

`setup-production.ts` loads the real companies, the ten concessions with their
surveyed boundaries and all current website content, and creates **one**
administrator with a one-time password. No demo data. Sign in, set up
two-factor, choose a password, then add people under **People & access**.

**Keep `APP_SECRET` safe offline.** It encrypts every vault file and every
two-factor secret. Lose it and the files cannot be read.

## 3. Day-one checklist

1. Settings → Group companies: confirm legal names and SECP CUINs.
2. Settings → Departments: set a head for each (they receive first escalations).
3. Leases: enter licence numbers, grant/expiry dates and fees from the deeds,
   or import the existing Excel register (template on the Import dialog).
4. Settings → Compliance calendar: confirm filing dates with the company secretary.
5. Settings → Reminders: confirm 7/3/1 days and the CEO escalation delay.
6. Connect gbmines.com ([website-integration.md](website-integration.md)).
7. Ask the CEO to pick a daily-brief time under Account & security.

## 4. Email and WhatsApp

- **Email**: set `SMTP_URL` (e.g. `smtps://user:pass@mail.host:465`) and `MAIL_FROM`.
- **WhatsApp Business Cloud API**: create an app at developers.facebook.com,
  add a WhatsApp number, and create a template named `ops_alert` (category:
  Utility, language: English) with body:
  `{{1}}` newline `{{2}}` newline `Open: {{3}}`.
  Put the permanent token in `WHATSAPP_TOKEN` and the number's ID in
  `WHATSAPP_PHONE_NUMBER_ID`. People opt in on their Account page.
- Until configured, messages are logged and marked "not configured" in the
  outbox. Nothing is lost: in-app notifications always work.

## 5. Letter reading (AI on your own server)

The platform works without a model: the built-in reader finds authorities,
reference numbers, dates and "within N days" deadlines. To add the model:

```bash
docker compose -f deploy/docker-compose.yml --env-file deploy/.env --profile ai up -d ollama
docker compose -f deploy/docker-compose.yml exec ollama ollama pull qwen2.5:7b-instruct
# set AI_PROVIDER=ollama in deploy/.env, then:
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d worker
```

OCR uses Tesseract (English + Urdu). For a fully offline server, download
`eng.traineddata` and `urd.traineddata` from the tessdata_fast repository into a
folder and set `OCR_LANG_PATH`. Scanned PDFs without a text layer: ask staff to
photograph pages (JPG) or scan with OCR enabled on the scanner; rasterising PDFs
on the server is a planned improvement.

## 6. Backups and restore test

The `backup` service writes an encrypted database dump and an encrypted copy of
the vault every 24 hours to `BACKUP_DIR`, keeps 30 days, and rsyncs to
`BACKUP_REMOTE` (the second Pakistani location). **Restore test every quarter:**

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -in db-YYYYMMDD-HHMM.sql.gz.enc -pass env:BACKUP_PASSPHRASE \
  | gunzip | psql -h <test-host> -U postgres dz_ops_restore
```

Then start a copy of the stack against the restored database and open a few
vault documents. Record the date in the audit trail (Settings has no button for
this yet; note it in the IT log).

## 7. Staff exits (same day)

People & access → **Disable**. Their sessions end immediately, their open tasks
become unassigned (reassign them from Deadlines), and the change is in the
audit trail. For lost phones: **Reset 2FA**.

## 8. Updates

```bash
git pull
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

Migrations run automatically before the web app and worker start.

## 9. n8n (optional)

For integrations staff want to change themselves (WhatsApp intake number,
Google Drive indexing during transition). Start with `--profile automation`;
it is served at `https://ops.gbmines.com/n8n/`. Core reminders and escalation
deliberately do **not** live in n8n: they are versioned and tested in the
platform's worker so a mis-click in a flow editor can never stop deadline alerts.

## 10. Health

- `docker compose ps`: all services "running"; `migrate` "exited (0)".
- `docker compose logs -f worker`: one line per delivery, no repeated errors.
- Audit trail page: "Chain intact". If it ever says FAILED, history was changed
  outside the app: escalate immediately.
