#!/usr/bin/env bash
# Explicit provisioning of a NEW dedicated host-local PG18 instance.
# Usage: sudo DDLI_DB_NAME=ddli_lite_cloud bash provision-remote-pg18.sh /absolute/path/to/api-package
# Creates only new resources. Run after the operator has approved this deployment.
set -euo pipefail
umask 077
root=${DDLI_PG_ROOT:-/opt/ddli-pg18}
name=${DDLI_PG_CONTAINER:-ddli-cloud-pg18}
volume=${DDLI_PG_VOLUME:-ddli-cloud-pg18-data}
database=${DDLI_DB_NAME:-ddli_lite_cloud}
owner=${DDLI_DB_OWNER:-ddli_owner}
runtime=${DDLI_DB_RUNTIME:-ddli_runtime}
port=${DDLI_PG_PORT:-15439}
package=${1:?Usage: provision-remote-pg18.sh /absolute/path/to/api-package}
cli="$package/tools/cloud-database.mjs"
fail() { echo "$1" >&2; exit 1; }
[[ "$root" == /* && "$root" != / && ! -e "$root" ]] || fail 'New absolute dedicated directory required; refusing overwrite'
[[ "$package" == /* && -f "$cli" ]] || fail 'Prepared API package with tools/cloud-database.mjs required'
[[ "$database" =~ ^ddli_lite_[a-z0-9_]{1,48}$ ]] || fail 'Dedicated database name required'
[[ "$owner" =~ ^[a-z_][a-z0-9_]{0,62}$ && "$runtime" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || fail 'Invalid role name'
[[ "$owner" != "$runtime" && "$owner" != ddli_admin && "$runtime" != ddli_admin ]] || fail 'Separate owner, runtime and management roles required'
[[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$ && "$volume" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}$ ]] || fail 'Invalid resource name'
[[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || fail 'Invalid loopback port'
for command in docker openssl node ss; do command -v "$command" >/dev/null || fail "Required command unavailable: $command"; done
node --input-type=module -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)' || fail 'Node 24 or newer required'
node "$cli" --help >/dev/null
docker image inspect postgres:18.6-alpine >/dev/null 2>&1 || fail 'Prepare the postgres:18.6-alpine image before provisioning'
! docker inspect "$name" >/dev/null 2>&1 || fail 'Container already exists; refusing overwrite'
! docker volume inspect "$volume" >/dev/null 2>&1 || fail 'Volume already exists; refusing overwrite'
[[ -z "$(ss -H -lnt "sport = :$port")" ]] || fail 'Requested port is already listening'
trap 'echo "New dedicated PG provisioning failed; created resources are preserved for inspection." >&2' ERR

mkdir -p "$root"/{tls,secrets,config,init,backup}
openssl rand -hex 32 > "$root/secrets/admin-password"
openssl rand -hex 32 > "$root/secrets/runtime-password"
openssl rand -hex 32 > "$root/secrets/csrf-secret"
openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 3650 -subj '/CN=DDLI PostgreSQL Private CA' \
  -keyout "$root/secrets/ca.key" -out "$root/tls/ca.crt" >/dev/null 2>&1
openssl req -newkey rsa:3072 -nodes -subj '/CN=DDLI Dedicated PostgreSQL' \
  -keyout "$root/tls/server.key" -out "$root/tls/server.csr" >/dev/null 2>&1
cat > "$root/config/server.ext" <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:127.0.0.1,IP:::1,DNS:localhost
EOF
openssl x509 -req -in "$root/tls/server.csr" -CA "$root/tls/ca.crt" -CAkey "$root/secrets/ca.key" \
  -CAcreateserial -days 397 -sha256 -extfile "$root/config/server.ext" -out "$root/tls/server.crt" >/dev/null 2>&1
chown -R 70:70 "$root/tls"
chmod 700 "$root/tls"
chmod 600 "$root/tls/server.key"
chmod 644 "$root/tls/ca.crt" "$root/tls/server.crt"
cat > "$root/config/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $port
ssl = on
ssl_cert_file = '/etc/ddli-tls/server.crt'
ssl_key_file = '/etc/ddli-tls/server.key'
ssl_min_protocol_version = 'TLSv1.2'
password_encryption = 'scram-sha-256'
hba_file = '/etc/ddli-pg/pg_hba.conf'
max_connections = 30
shared_buffers = '64MB'
work_mem = '4MB'
maintenance_work_mem = '32MB'
statement_timeout = '30s'
idle_in_transaction_session_timeout = '30s'
log_statement = 'none'
log_min_error_statement = 'panic'
EOF
cat > "$root/config/pg_hba.conf" <<EOF
local all ddli_admin trust
local all all reject
hostnossl all all 0.0.0.0/0 reject
hostnossl all all ::/0 reject
hostssl $database ddli_admin 127.0.0.1/32 scram-sha-256
hostssl $database $runtime 127.0.0.1/32 scram-sha-256
host all all 0.0.0.0/0 reject
host all all ::/0 reject
EOF
chmod 755 "$root/config"
chmod 644 "$root/config/"*.conf
# Only roles/database ownership are initialized here; the versioned CLI owns all schema changes.
password=$(cat "$root/secrets/runtime-password")
[[ "$password" =~ ^[0-9a-f]{64}$ ]] || fail 'Generated password invalid'
{
  printf 'CREATE ROLE "%s" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n' "$owner"
  printf 'CREATE ROLE "%s" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '\''%s'\'' CONNECTION LIMIT 12;\n' "$runtime" "$password"
  printf 'ALTER DATABASE "%s" OWNER TO "%s";\n' "$database" "$owner"
  printf 'REVOKE ALL ON DATABASE "%s" FROM PUBLIC;\nREVOKE CREATE ON SCHEMA public FROM PUBLIC;\n' "$database"
} > "$root/init/roles.sql"
unset password
DDLI_PRIVATE_ROOT="$root" DDLI_DATABASE_NAME="$database" DDLI_RUNTIME_ROLE="$runtime" DDLI_DATABASE_PORT="$port" \
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const root=process.env.DDLI_PRIVATE_ROOT
const database=process.env.DDLI_DATABASE_NAME
const port=process.env.DDLI_DATABASE_PORT
const ca=readFileSync(join(root,'tls/ca.crt'),'utf8')
for (const [file,user,passwordFile] of [
  ['management.json','ddli_admin','admin-password'],
  ['runtime-database.json',process.env.DDLI_RUNTIME_ROLE,'runtime-password']
]) {
  const password=readFileSync(join(root,'secrets',passwordFile),'utf8').trim()
  const databaseUrl='postgresql://'+encodeURIComponent(user)+':'+encodeURIComponent(password)+'@127.0.0.1:'+port+'/'+database
  writeFileSync(join(root,'secrets',file),JSON.stringify({databaseUrl,ca})+'\n',{mode:0o600,flag:'wx'})
}
JS
docker volume create --label io.ddli.scope=cloud-pg18 "$volume" >/dev/null
docker run -d --pull=never --name "$name" --label io.ddli.scope=cloud-pg18 \
  --restart unless-stopped --network host --memory 512m --memory-swap 512m --cpus 0.75 --pids-limit 128 \
  --log-opt max-size=5m --log-opt max-file=3 \
  --mount "type=volume,source=$volume,target=/var/lib/postgresql" \
  --mount "type=bind,source=$root/tls,target=/etc/ddli-tls,readonly" \
  --mount "type=bind,source=$root/config,target=/etc/ddli-pg,readonly" \
  --mount "type=bind,source=$root/secrets/admin-password,target=/run/secrets/admin-password,readonly" \
  -e POSTGRES_USER=ddli_admin -e POSTGRES_DB="$database" -e POSTGRES_PASSWORD_FILE=/run/secrets/admin-password \
  postgres:18.6-alpine -c config_file=/etc/ddli-pg/postgresql.conf >/dev/null
ready=0
for i in $(seq 1 40); do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U ddli_admin -d "$database" -p "$port" >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[[ "$ready" == 1 ]] || fail 'Dedicated database not ready'
docker exec -i "$name" psql -X -q -v ON_ERROR_STOP=1 -U ddli_admin -d "$database" -p "$port" < "$root/init/roles.sql"
mv "$root/init/roles.sql" "$root/secrets/roles-applied.sql"
node "$cli" migrate --database "$database" --owner-role "$owner" --runtime-role "$runtime" --config-file "$root/secrets/management.json"
echo 'Dedicated PG18 schema and runtime grants are ready on loopback with verified TLS.'
echo 'Create the first administrator with tools/cloud-database.mjs bootstrap-admin and a private password file.'
