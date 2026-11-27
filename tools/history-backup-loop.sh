#!/bin/sh
# Only the dedicated local DDLI database; no deletion, upload or restore.
set -eu
umask 077
PGDATABASE=$(cat /run/ddlitab/database)
printf '%s' "$PGDATABASE" | grep -Eq '^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$' || exit 1
export PGHOST=ddlitab-db PGPORT=5432 PGDATABASE PGUSER=ddlitab_runtime
export PGCONNECT_TIMEOUT=10 PGPASSFILE=/tmp/pgpass
cp /run/ddlitab/backup.pgpass "$PGPASSFILE"
chmod 600 "$PGPASSFILE"
while :; do
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  target="/backups/scheduled-$stamp-$$.dump"
  if timeout 180 pg_dump -Fc --no-owner --no-acl -f "$target.part" &&
     pg_restore --list "$target.part" > "$target.list.part"; then
    mv "$target.part" "$target"
    mv "$target.list.part" "$target.list"
    sha256sum "$target" > "$target.sha256"
    date -u +%s > /backups/last-success
    printf '%s backup completed; next backup in 86400 seconds\n' "$stamp"
    sleep 86400
  else
    # Leave incomplete files identifiable for inspection; never count as success.
    printf '%s backup failed; retry in 300 seconds\n' "$stamp" >&2
    sleep 300
  fi
done
