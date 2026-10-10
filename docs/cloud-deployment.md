# Cloud deployment (low cost)

A managed alternative to the on-premises stack in [operations.md](operations.md).
Three services, close to free to start:

| Piece | Service | Cost to start |
|---|---|---|
| Database | **Supabase** Postgres, Southeast Asia (Singapore) | Free plan; Pro (US$25/mo) once in daily use |
| Files and backups | **Cloudflare R2**, two buckets | Free up to 10 GB, no egress fees |
| App server | **Oracle Cloud Always Free** Ampere A1 VM (ARM), Singapore | Free |
| HTTPS, DNS, shielding the server | **Cloudflare** (proxied DNS, Origin Certificate) | Free |

```
Staff / investors / gbmines.com ──HTTPS──▶ Cloudflare ──HTTPS (origin cert)──▶ Oracle VM
                                                                         Caddy → web, worker, backup
                                     Supabase Postgres (Singapore) ◀──TLS── web, worker
                                     Cloudflare R2 (dz-vault, dz-backups) ◀── web, worker, backup
```

The app is the same. What changes in this stack:

- **Database**: no `db` container. Web and worker connect to Supabase as the
  low-privilege `dz_app` role, so row-level security still applies.
  Migrations and backups connect as Supabase's `postgres` owner.
- **Files**: stored in R2 (`STORAGE_DRIVER=s3`). Every file is still AES-256-GCM
  encrypted by the app before upload. Without `APP_SECRET` the bucket is unreadable.
- **Backups**: each night an encrypted `pg_dump` goes to the `dz-backups` bucket,
  and the vault files are copied there too.
- **Network**: only Cloudflare can reach the server (`deploy/Caddyfile.cloud`
  drops everything else), so visitor IPs come from `CF-Connecting-IP`.

> **Data residency.** The proposal says the platform is hosted in Pakistan. Under
> this plan the database sits in Singapore, and files and backups are in Cloudflare R2.
> Get the CEO's sign-off on that change before go-live. The application-level
> encryption of vault files and two-factor secrets is unchanged.

---

## 1. Supabase (database)

1. Create a project. **Region: Southeast Asia (Singapore)**. Use a long
   generated database password and keep it with `APP_SECRET`.
2. **Turn off the Data API.** Go to *Project Settings → Data API*, switch off
   *Enable Data API* and save. The platform never uses it.
   Migration `0006_supabase_hardening.sql` also revokes every privilege from Supabase's
   `anon`, `authenticated` and `service_role` roles. Disabling the Data API is a second lock
   on the same door: without it, the auto-generated REST API would expose
   `users`, `sessions` and `api_keys`.
3. *Database → Settings*: turn on **Enforce SSL**. Under *Network
   Restrictions*, allow only the VM's public IP (fill this in after step 3).
4. Click **Connect** and copy two connection strings:
   - **Transaction pooler** (port 6543). Use it for `DATABASE_URL`, with the user changed to
     `dz_app.<project-ref>` and the password set to `APP_DB_PASSWORD`.
   - **Session pooler** (port 5432), user `postgres.<project-ref>`. Use it for
     `DATABASE_OWNER_URL`.
   Add `?sslmode=require` to both. The pooler hostnames use IPv4, so the VM needs no IPv6.
5. You don't need Supabase Auth, Storage or Edge Functions. Never put the `anon` or
   `service_role` keys anywhere.

On the Free plan Supabase does not back up your database, and it pauses a project
that sees no activity for a week. The worker queries every few seconds, and
section 6 covers backups. Move to Pro when the platform carries real work.

## 2. Cloudflare R2 (files and backups)

1. *R2 → Create bucket*: create `dz-vault` and `dz-backups`. Set the location hint to
   *Asia-Pacific*. Leave public access **off** on both.
2. *R2 → Manage API tokens → Create*: choose **Object Read & Write**, limited to
   those two buckets. Copy the Access Key ID, the Secret Access Key and the S3 endpoint
   (`https://<account-id>.r2.cloudflarestorage.com`).
3. Recommended: on `dz-backups`, add a **bucket lock** rule (retention of 30
   days or more). Then even a compromised server cannot delete recent backups.

## 3. Oracle Cloud VM (app server)

1. Sign up with **home region Singapore** (`ap-singapore-1`). The home region
   cannot be changed later, and Always Free resources live only there.
2. *Compute → Create instance*:
   - Image: **Ubuntu 24.04** (aarch64).
   - Shape: **VM.Standard.A1.Flex**, 4 OCPU / 24 GB (the whole free allowance), or
     2 / 12 to keep room for a second VM.
   - Boot volume: 100 GB. Add your SSH key.
   If you see "Out of host capacity", retry later or in another availability
   domain. Upgrading the account to Pay-As-You-Go (still free within the
   Always Free limits) usually fixes it. It also stops Oracle reclaiming
   the instance when it looks idle.
3. Networking: in the VCN's security list, allow TCP **80 and 443** from
   0.0.0.0/0. Allow 22 only from your office IP.
4. On the VM:

   ```bash
   # Oracle's Ubuntu images block everything but SSH in iptables.
   sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -m state --state NEW -j ACCEPT
   sudo netfilter-persistent save
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # log out and back in
   sudo apt-get install -y unattended-upgrades
   ```

## 4. Cloudflare (DNS and HTTPS)

1. In the `gbmines.com` zone, add an **A record** `ops` pointing to the VM's public IP
   with **Proxied** (orange cloud) on.
2. *SSL/TLS → Overview*: **Full (strict)**.
3. *SSL/TLS → Origin Server → Create certificate* for `ops.gbmines.com` (RSA,
   15 years). On the VM, save the certificate as `deploy/certs/origin.pem` and the key as
   `deploy/certs/origin-key.pem`, then run `chmod 600 deploy/certs/*`. Git ignores
   this folder.
4. If Bot Fight Mode or WAF rules are on, exempt `/api/public/*`. The website's
   server (Vercel) calls it directly, without a browser.
5. Optional: put the staff app behind **Cloudflare Access** (Zero Trust, free
   for up to 50 users), with a bypass for `/api/public/*` and `/dr/*`.

## 5. First deployment

```bash
git clone <repo> /srv/dz-ops && cd /srv/dz-ops
cp deploy/.env.cloud.example deploy/.env && chmod 600 deploy/.env
# Fill every value: secrets with  openssl rand -hex 32, plus the Supabase and R2 details.
alias dz='docker compose -f deploy/docker-compose.cloud.yml --env-file deploy/.env'
dz up -d --build
dz run --rm migrate sh -c \
  'npx tsx scripts/setup-production.ts you@gbmines.com "Your Name" && cat .data/first-admin.txt'
```

The first build runs on the ARM VM itself and takes a few minutes. Then
continue with the day-one checklist in [operations.md](operations.md#3-day-one-checklist).

**Keep `APP_SECRET` and `BACKUP_PASSPHRASE` safe offline.** Without them the
vault files and backups cannot be read.

## 6. Backups and restore

The `backup` service runs at `BACKUP_HOUR_UTC` (default 21:00 UTC, 02:00 in Pakistan) and:

- writes `db/db-YYYYMMDD-HHMM.sql.gz.enc` and a `.sha256` file to `dz-backups`,
  deleting dumps older than `BACKUP_KEEP_DAYS` (30 by default);
- copies new vault files to `dz-backups/files/`. The copy never deletes.

To run a backup now: `dz run --rm backup now`. To be warned when a night is missed, set
`BACKUP_PING_URL` to a free healthchecks.io check.

**Restore test every quarter**, into a new Supabase project:

```bash
# 1. In the new project's SQL editor:
#      create extension if not exists pg_trgm schema extensions;
#      create role dz_app login password '<APP_DB_PASSWORD>';
#      alter role dz_app set search_path = public, extensions;
# 2. Download the dump from R2 (dashboard or rclone), then:
openssl enc -d -aes-256-cbc -pbkdf2 -in db-YYYYMMDD-HHMM.sql.gz.enc -pass env:BACKUP_PASSPHRASE \
  | gunzip | psql "<new project's session pooler URL>"
```

Point a copy of the stack at it, open a few vault documents, and check that the
Audit page says "Chain intact".

## 7. Updates and health

```bash
cd /srv/dz-ops && git pull && dz up -d --build
```

Migrations run before the web app and worker start. For health checks, follow
[operations.md §10](operations.md#10-health), using `dz` in place of `docker compose`.
