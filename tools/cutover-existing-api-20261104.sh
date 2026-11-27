#!/bin/bash
# One-time controlled upgrade of the existing DDLI API. No other site's configuration is edited.
set -euo pipefail
umask 077
upgrade_dir=/opt/ddli-api/upgrades/20261104-controlled-upgrade
cutover_dir="$upgrade_dir/cutover"
image=ddli-independent-api:upgrade-20261104080938428
image_id=sha256:dc445d60c88238dcdecabc402ef9b48646015241678224c8cf6cfea6237b2e45
old_image_id=sha256:54e093295d943aca36ba8bd6015cab6db70444cf128b38f97a4caf64510fd4ff
api=ddli-independent-api
rollback=ddli-independent-api-rollback-20261104
proxy=/opt/1panel/www/sites/tabapi.ddli.cn/proxy/root.conf
hba=/opt/ddli-pg18/config/pg_hba.conf
old_stopped=0
old_renamed=0
policy_changed=0
proxy_changed=0
hba_changed=0
committed=0
phase() { printf '{"phase":"%s","utc":"%s"}\n' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"; }
reload_proxy() {
 docker exec 1Panel-openresty-JVSu openresty -t || return 1
 docker exec 1Panel-openresty-JVSu openresty -s reload || return 1
}
restore_proxy() {
 if [ "$proxy_changed" = 1 ]; then
  install -m 644 -o 0 -g 0 "$upgrade_dir/proxy.before.conf" "$proxy.upgrade-restore" || return 1
  mv -- "$proxy.upgrade-restore" "$proxy" || return 1
  reload_proxy || return 1
  cmp -- "$proxy" "$upgrade_dir/proxy.before.conf" || return 1
  proxy_changed=0
 fi
}
restore_hba() {
 if [ "$hba_changed" = 1 ]; then
  install -m 644 -o 0 -g 0 "$upgrade_dir/pg_hba.before.conf" "$hba.upgrade-restore" || return 1
  mv -- "$hba.upgrade-restore" "$hba" || return 1
  docker exec ddli-remote-pg18 psql -X -q -A -t -p 15439 -U ddli_admin -d ddli_lite_preview -v ON_ERROR_STOP=1 -c 'SELECT pg_reload_conf()' >/dev/null || return 1
  cmp -- "$hba" "$upgrade_dir/pg_hba.before.conf" || return 1
  hba_changed=0
 fi
}
cleanup() {
 result=$?
 trap - EXIT HUP INT TERM
 set +e
 recovery_ok=1
 restore_hba || recovery_ok=0
 if [ "$committed" = 0 ]; then
  if [ "$old_renamed" = 1 ] && [ "$(docker inspect --format '{{.Image}}' "$rollback" 2>/dev/null)" = "$old_image_id" ]; then
   if [ "$(docker inspect --format '{{.Image}}' "$api" 2>/dev/null)" = "$image_id" ]; then
    docker update --restart=no "$api" >/dev/null || recovery_ok=0
    docker stop --time 10 "$api" >/dev/null || recovery_ok=0
    docker rename "$api" ddli-independent-api-failed-upgrade-20261104 || recovery_ok=0
   fi
   docker rename "$rollback" "$api" || recovery_ok=0
  fi
  if [ "$(docker inspect --format '{{.Image}}' "$api" 2>/dev/null)" = "$old_image_id" ]; then
   if [ "$policy_changed" = 1 ]; then docker update --restart=unless-stopped "$api" >/dev/null || recovery_ok=0; fi
   if [ "$old_stopped" = 1 ]; then docker start "$api" >/dev/null || recovery_ok=0; fi
   test "$(docker inspect --format '{{.State.Running}}' "$api" 2>/dev/null)" = true || recovery_ok=0
  else recovery_ok=0
  fi
  if [ "$recovery_ok" = 1 ] && [ "$proxy_changed" = 1 ]; then
   old_ready=0
   for n in 1 2 3 4 5 6 7 8 9 10; do
    if docker exec "$api" node --input-type=module -e 'import fs from "node:fs";import http from "node:http";import {signServiceRequest} from "/app/webos/ddli-lite/src/service-auth.mjs";const c=JSON.parse(fs.readFileSync("/run/ddli/config.json","utf8"));const target="/dtab/auth/session",headers=new Headers({origin:c.DDLI_LITE_ORIGIN,"x-dtab-client":"newtab-v1"});Object.entries(signServiceRequest({key:c.DDLI_SERVICE_KEY,method:"GET",target,headers,body:Buffer.alloc(0)})).forEach(([k,v])=>headers.set(k,v));await new Promise((resolve,reject)=>{const q=http.get({hostname:"127.0.0.1",port:38283,path:target,headers:{...Object.fromEntries(headers),host:"tabapi.ddli.cn"}},r=>{r.resume();r.statusCode===401?resolve():reject(Error("OLD_API_NOT_READY"))});q.on("error",reject);q.setTimeout(3000,()=>q.destroy(Error("TIMEOUT")))})' >/dev/null 2>&1; then old_ready=1; break; fi
    sleep 1
   done
   test "$old_ready" = 1 || recovery_ok=0
  fi
  if [ "$recovery_ok" = 1 ]; then
   restore_proxy || recovery_ok=0
  fi
  if [ "$recovery_ok" = 1 ]; then phase 'upgrade-not-committed-original-service-restored'; else phase 'recovery-incomplete-requires-review'; result=1; fi
 else
  # Once traffic is released, never silently roll business data back.
  restore_proxy || recovery_ok=0
  if [ "$recovery_ok" != 1 ]; then phase 'new-api-preserved-proxy-recovery-required'; result=1; fi
 fi
 exit "$result"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

test "$(docker image inspect --format '{{.Id}}' "$image")" = "$image_id"
test "$(docker inspect --format '{{.Image}}' "$api")" = "$old_image_id"
test "$(docker inspect --format '{{.State.Running}}' "$api")" = true
test "$(docker inspect --format '{{.Config.Image}}' ddli-remote-pg18)" = 'postgres:18.6-alpine'
if docker container inspect "$rollback" >/dev/null 2>&1; then exit 41; fi
if docker container inspect ddli-independent-api-failed-upgrade-20261104 >/dev/null 2>&1; then exit 42; fi
test ! -e "$cutover_dir"
cmp -- "$proxy" "$upgrade_dir/proxy.before.conf"
cmp -- "$hba" "$upgrade_dir/pg_hba.before.conf"
cmp -- /opt/ddli-api/secrets/config.json "$upgrade_dir/api-config.before.private.json"
docker run --rm --user 0 --network none --mount type=bind,src="$upgrade_dir/technical-gates.json",dst=/gates.json,readonly --entrypoint node "$image" --input-type=module -e 'import fs from "node:fs";const g=JSON.parse(fs.readFileSync("/gates.json","utf8"));if(g.imageId!=="sha256:dc445d60c88238dcdecabc402ef9b48646015241678224c8cf6cfea6237b2e45"||!g.cloneCallersPassed||!g.finalImagePersistencePassed||!g.legacyRollbackPassed||!g.offServerBackupVerified||!g.productionTlsPassed)process.exit(1)'
install -d -m 700 "$cutover_dir"
docker run --rm -i --user 0 --network none --mount type=bind,src="$upgrade_dir",dst=/upgrade --entrypoint node "$image" --input-type=module <<'JS'
import fs from 'node:fs';
const text=fs.readFileSync('/upgrade/proxy.before.conf','utf8');
const pattern=/location\s+\^~\s+\/\s*\{/g;
if((text.match(pattern)||[]).length!==1||!/proxy_pass\s+http:\/\/127\.0\.0\.1:38283\s*;/.test(text))throw Error('PROXY_CONTRACT_CHANGED');
fs.writeFileSync('/upgrade/cutover/proxy.maintenance.conf',text.replace(pattern,match=>match+'\n    return 503; # DDLI controlled upgrade\n'),{mode:0o600,flag:'wx'});
JS
# Stop external traffic before any database or container change.
install -m 644 -o 0 -g 0 "$cutover_dir/proxy.maintenance.conf" "$proxy.upgrade-maintenance"
proxy_changed=1
mv -- "$proxy.upgrade-maintenance" "$proxy"
started_epoch=$(date -u +%s)
reload_proxy
maintenance_status=000
for n in 1 2 3 4 5 6 7 8 9 10; do
 maintenance_status=$(curl --silent --show-error --max-time 5 --output /dev/null --write-out '%{http_code}' https://tabapi.ddli.cn/dtab/auth/session) || maintenance_status=000
 if [ "$maintenance_status" = 503 ]; then break; fi
 sleep 1
done
printf '{"maintenanceHttpStatus":"%s"}\n' "$maintenance_status"
test "$maintenance_status" = 503
phase 'maintenance-enabled'
policy_changed=1
docker update --restart=no "$api" >/dev/null
old_stopped=1
docker stop --time 10 "$api" >/dev/null

fingerprint() {
 docker exec -i ddli-remote-pg18 psql -X -q -A -t -p 15439 -U ddli_admin -d ddli_lite_preview -v ON_ERROR_STOP=1 <<'SQL'
BEGIN READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT jsonb_build_object('table',name,'rows',rows,'md5',hash) FROM (
 SELECT 'members' name,count(*) rows,md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) hash FROM aitab_lite.members t
 UNION ALL SELECT 'sessions',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM aitab_lite.sessions t
 UNION ALL SELECT 'documents',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM aitab_lite.documents t
 UNION ALL SELECT 'login_buckets',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM aitab_lite.login_buckets t
 UNION ALL SELECT 'schema_version',count(*),md5(COALESCE(string_agg(to_jsonb(t)::text,E'\n' ORDER BY to_jsonb(t)::text),'')) FROM aitab_lite.schema_version t
) checks ORDER BY name;
ROLLBACK;
SQL
}
fingerprint > "$cutover_dir/base-data.before.jsonl"
docker exec ddli-remote-pg18 pg_dump -U ddli_admin -p 15439 -d ddli_lite_preview --format=custom --create > "$cutover_dir/final-before.dump"
docker exec -i ddli-remote-pg18 pg_restore --list < "$cutover_dir/final-before.dump" > "$cutover_dir/final-before.toc"
sha256sum "$cutover_dir/final-before.dump" > "$cutover_dir/final-before.dump.sha256"
phase 'final-backup-complete'

{ printf 'hostssl ddli_lite_preview ddli_admin 127.0.0.1/32 scram-sha-256\n'; cat "$hba"; } > "$hba.upgrade-migration"
chmod 644 "$hba.upgrade-migration"
hba_changed=1
mv -- "$hba.upgrade-migration" "$hba"
docker exec ddli-remote-pg18 psql -X -q -A -t -p 15439 -U ddli_admin -d ddli_lite_preview -v ON_ERROR_STOP=1 -c 'SELECT pg_reload_conf()' >/dev/null
maintenance_run() {
 docker run --rm --user 0 --network host --mount type=bind,src="$upgrade_dir/production",dst=/private,readonly --mount type=bind,src="$upgrade_dir/public-catalog.json",dst=/public-catalog.json,readonly "$image" node "$@"
}
maintenance_run /app/tools/cloud-database.mjs adopt-v2 --database ddli_lite_preview --owner-role ddli_owner --runtime-role ddli_runtime --config-file /private/migration-config.private.json
maintenance_run /app/tools/cloud-database.mjs status --database ddli_lite_preview --config-file /private/migration-config.private.json
maintenance_run /app/tools/cloud-catalog.mjs import --config /private/api-config.private.json --file /public-catalog.json
fingerprint > "$cutover_dir/base-data.after.jsonl"
cmp -- "$cutover_dir/base-data.before.jsonl" "$cutover_dir/base-data.after.jsonl"
restore_hba
phase 'migration-and-original-data-verification-complete'

old_renamed=1
docker rename "$api" "$rollback"
docker run -d --name "$api" --label project=ddlitab --label release=upgrade-20261104080938428 --network host --restart unless-stopped --memory 268435456 --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,size=64m --log-opt max-size=10m --log-opt max-file=3 --mount type=bind,src="$upgrade_dir/production/api-config.private.json",dst=/run/ddli/config.json,readonly --mount type=bind,src=/opt/ddli-api/backups,dst=/run/ddli-backups,readonly --health-cmd='node -e "fetch(\"http://127.0.0.1:38283/healthz\").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"' --health-interval=15s --health-timeout=5s --health-start-period=10s --health-retries=3 "$image" >/dev/null
ready=0
for n in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
 if docker exec "$api" node --input-type=module -e 'const r=await fetch("http://127.0.0.1:38283/healthz");const j=await r.json();if(r.status!==200||j.ready!==true)process.exit(1)' >/dev/null 2>&1; then ready=1; break; fi
 sleep 1
done
test "$ready" = 1
test "$(docker inspect --format '{{.Image}}' "$api")" = "$image_id"
phase 'new-api-local-health-passed'
# From here onward data must not be automatically downgraded.
committed=1
restore_proxy
finished_epoch=$(date -u +%s)
printf '{"cutoverCommitted":true,"maintenanceSeconds":%s,"oldFiveTablesUnchanged":true,"oldContainerPreserved":true,"hbaRestored":true,"proxyRestored":true}\n' "$((finished_epoch-started_epoch))"
phase 'original-api-entrypoint-released'
