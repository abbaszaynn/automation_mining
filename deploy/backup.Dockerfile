# Backup runner for the cloud stack: pg_dump 17 (dumps Supabase's Postgres 15
# or 17) plus rclone for Cloudflare R2.
FROM postgres:17-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends rclone curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY backup-cloud.sh /usr/local/bin/backup-cloud.sh
RUN chmod 755 /usr/local/bin/backup-cloud.sh
USER postgres
ENTRYPOINT ["/usr/local/bin/backup-cloud.sh"]
