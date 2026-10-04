#!/usr/bin/env bash
# Daily encrypted backup: database dump + vault files (already encrypted by the
# app), written to $BACKUP_DIR and, if configured, copied to a second site.
#
# Restore test (do this every quarter, per the proposal):
#   openssl enc -d -aes-256-cbc -pbkdf2 -in db-YYYYMMDD.sql.gz.enc -pass env:BACKUP_PASSPHRASE | gunzip | psql -h <test-db> -U dz_owner dz_ops_restore
set -euo pipefail
stamp=$(date +%Y%m%d-%H%M)
out=/backups
mkdir -p "$out"

pg_dump -h db -U dz_owner -d dz_ops --format=plain --no-owner \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$out/db-$stamp.sql.gz.enc"

tar -C /files -czf - . \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$out/files-$stamp.tar.gz.enc"

sha256sum "$out/db-$stamp.sql.gz.enc" "$out/files-$stamp.tar.gz.enc" > "$out/SHA256SUMS-$stamp"

# Keep 30 days locally.
find "$out" -type f -mtime +30 -delete

# Second location in Pakistan (rsync over SSH), e.g. BACKUP_REMOTE=backup@10.0.0.20:/srv/dz
if [[ -n "${BACKUP_REMOTE:-}" ]]; then
  apt-get -qq update >/dev/null 2>&1 && apt-get -qq install -y rsync openssh-client >/dev/null 2>&1 || true
  rsync -a --delete-after "$out/" "$BACKUP_REMOTE/"
fi
echo "[backup] $stamp done"
