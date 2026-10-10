#!/usr/bin/env bash
# Nightly encrypted backup for the cloud stack:
#   * database: pg_dump of the app schema, gzip, AES-256 with BACKUP_PASSPHRASE,
#     uploaded to r2:$BACKUP_BUCKET/db/ and kept BACKUP_KEEP_DAYS days
#   * vault files: copied from the vault bucket to r2:$BACKUP_BUCKET/files/
#     (already AES-256-GCM encrypted by the app; copy never deletes)
#
#   backup-cloud.sh        run every night at BACKUP_HOUR_UTC (default 21 = 02:00 PKT)
#   backup-cloud.sh now    run once and exit
#
# Restore: docs/cloud-deployment.md, "Backups and restore".
set -euo pipefail
: "${DATABASE_OWNER_URL:?}" "${BACKUP_PASSPHRASE:?}" "${BACKUP_BUCKET:?}"
: "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY_ID:?}" "${S3_SECRET_ACCESS_KEY:?}"

export RCLONE_CONFIG_R2_TYPE=s3 \
  RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
  RCLONE_CONFIG_R2_ENDPOINT="$S3_ENDPOINT" \
  RCLONE_CONFIG_R2_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" \
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY" \
  RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true

hour=${BACKUP_HOUR_UTC:-21}
keep=${BACKUP_KEEP_DAYS:-30}

run() {
  local stamp name
  stamp=$(date -u +%Y%m%d-%H%M)
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  name="db-$stamp.sql.gz.enc"

  # Only the app's schema: Supabase's own schemas are theirs to manage.
  pg_dump "$DATABASE_OWNER_URL" --schema=public --format=plain --no-owner \
    | gzip -9 \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$tmp/$name"
  (cd "$tmp" && sha256sum "$name" > "$name.sha256")

  rclone copy "$tmp" "r2:$BACKUP_BUCKET/db/"
  rclone delete "r2:$BACKUP_BUCKET/db/" --min-age "${keep}d"
  rclone copy "r2:$S3_BUCKET" "r2:$BACKUP_BUCKET/files/"

  # Optional dead-man's switch, e.g. a free healthchecks.io check that emails
  # you when a night is missed.
  if [[ -n "${BACKUP_PING_URL:-}" ]]; then curl -fsS -m 10 --retry 3 "$BACKUP_PING_URL" >/dev/null || true; fi
  echo "[backup] $stamp done ($(du -h "$tmp/$name" | cut -f1))"
}

if [[ "${1:-}" == "now" ]]; then
  run
  exit 0
fi

while true; do
  now=$(date -u +%s)
  next=$(date -u -d "today ${hour}:00" +%s)
  (( next > now )) || next=$(date -u -d "tomorrow ${hour}:00" +%s)
  echo "[backup] next run $(date -u -d "@$next" '+%Y-%m-%d %H:%M UTC')"
  sleep $(( next - now ))
  # A separate process, so `set -e` applies to the run (it would not inside `run ||`).
  "$0" now || echo "[backup] FAILED at $(date -u '+%Y-%m-%d %H:%M UTC')" >&2
done
