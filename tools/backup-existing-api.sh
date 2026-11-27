#!/bin/sh
# Run on the existing DDLI API host; the database container supplies PG18 tools.
# This exports only this project's schema. It never deletes existing archives.
set -eu
umask 077
backup_dir=/opt/ddli-api/backups/scheduled
container=ddli-remote-pg18
test -d "$backup_dir"
test ! -L "$backup_dir"
exec 9>/run/lock/ddlitab-api-backup.lock
flock -n 9 || exit 0

# The API reads this small result through its existing read-only archive mount.
# Do not copy stderr, command arguments or configuration into the result.
write_backup_result() {
 status_at=$(date -u +%Y-%m-%dT%H:%M:%SZ) || return 1
 status_part="$backup_dir/last-run.$$.part"
 (
  set -C
  printf '{"status":"%s","at":"%s","stage":"%s","exitCode":%s}\n' "$1" "$status_at" "$stage" "$2" > "$status_part"
 ) || return 1
 chown 1000:1000 "$status_part" || return 1
 chmod 600 "$status_part" || return 1
 mv -- "$status_part" "$backup_dir/last-run.json" || return 1
}
finish_backup() {
 backup_exit=$?
 trap - 0 HUP INT TERM
 backup_status=failed
 if [ "$backup_exit" -eq 0 ]; then backup_status=success; fi
 if ! write_backup_result "$backup_status" "$backup_exit"; then
  if [ "$backup_exit" -eq 0 ]; then backup_exit=1; fi
  printf '{"passed":false,"stage":"result-record","exitCode":%s}\n' "$backup_exit" >&2
 elif [ "$backup_exit" -eq 0 ]; then
  printf '{"passed":true,"name":"%s","bytes":%s,"sha256":"%s","deletedArchives":0}\n' "$name" "$bytes" "$digest"
 else
  printf '{"passed":false,"stage":"%s","exitCode":%s}\n' "$stage" "$backup_exit" >&2
 fi
 exit "$backup_exit"
}
stage=target
trap finish_backup 0
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
test "$(docker inspect --format '{{.Config.Image}}' "$container")" = 'postgres:18.6-alpine'
test "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$container")" = 'ddli-remote-pg18-data'
stage=prepare
name="scheduled-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
archive="$backup_dir/$name"
part="$archive.part"
test ! -e "$archive"
test ! -e "$part"
stage=dump
docker exec -e 'PGOPTIONS=-c default_transaction_read_only=on' "$container" pg_dump -U ddli_admin -p 15439 -d ddli_lite_preview --format=custom --schema=aitab_lite > "$part"
stage=archive-check
test -s "$part"
docker exec -i "$container" pg_restore --list < "$part" > "$archive.toc"
stage=checksum
digest=$(sha256sum "$part" | cut -d ' ' -f1)
bytes=$(stat -c %s "$part")
printf '%s  %s\n' "$digest" "$name" > "$archive.sha256"
stage=publish
chown 1000:1000 "$part" "$archive.toc" "$archive.sha256"
chmod 600 "$part" "$archive.toc" "$archive.sha256"
mv -- "$part" "$archive"
stage=success-marker
marker="$backup_dir/last-success.$$.part"
date -u +%s > "$marker"
chown 1000:1000 "$marker"
chmod 600 "$marker"
mv -- "$marker" "$backup_dir/last-success"
stage=complete
