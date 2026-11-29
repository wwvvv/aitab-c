import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const action = process.argv[2] || 'up';
if (!['up','stop','clean'].includes(action)) throw Error('Usage: node tools/local-preview.mjs up|stop|clean');
const secretFile = 'runtime/local-preview/.env.local';
function run(cmd, args, {capture = false, cwd = root, env = process.env} = {}) {
  const child = spawnSync(cmd, args, {cwd, env, encoding:'utf8', stdio:capture ? 'pipe' : 'inherit'});
  if (child.error) throw child.error;
  if (child.status !== 0) throw Error(`${path.basename(cmd)} failed (${child.status})`);
  return child.stdout?.trim();
}
// Never target an SSH/TCP Docker context. No Wrangler or provider credentials are needed.
const endpoint = process.env.DOCKER_HOST || run('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],{capture:true});
if (!/^(?:npipe:\/\/|unix:\/\/\/)/.test(endpoint) || (process.env.DOCKER_HOST && process.env.DOCKER_CONTEXT)) throw Error('Local Docker Desktop context required');
if (action === 'up') {
  await mkdir(path.dirname(secretFile), {recursive:true});
  const secret = () => randomBytes(32).toString('hex');
  const generated = Object.fromEntries(['POSTGRES_PASSWORD','PREVIEW_USER_PASSWORD','PREVIEW_CREATOR_PASSWORD','AITAB_LOCAL_REVIEWER_PASSWORD','CSRF_SECRET'].map(k => [k,secret()]));
  generated.AITAB_LOCAL_REVIEWER_EMAIL = `qa-review-${randomBytes(6).toString('hex')}@example.invalid`;
  try { await writeFile(secretFile,Object.entries(generated).map(([k,v])=>`${k}=${v}\n`).join(''),{flag:'wx',mode:0o600}); }
  catch(error) {if(error.code!=='EEXIST')throw error;}
}
const secrets = parseEnv(await readFile(secretFile,'utf8'));
const compose = (...args) => run('docker',['compose','--env-file',secretFile,'-p','aitab-local-preview','-f','source/container/local-preview/docker-compose.yml',...args],{env:{...process.env,...secrets},capture:args[0]==='ps'});
if (action !== 'up') {
  compose(...(action === 'clean' ? ['down','--volumes'] : ['stop']));
} else {
  // Docker-backed Wrangler serves compiled browser assets. Build from the installed locks without registry access.
  for(const img of ['postgres:18.6-alpine','aitab-v3-workers:local']) run('docker',['image','inspect','--format','{{.Id}}',img],{capture:true});
  const openDir = path.resolve('source/admin/apps/web-antd');
  const openRequire = createRequire(path.join(openDir,'package.json'));
  const vite = path.join(path.dirname(openRequire.resolve('vite/package.json')), 'bin/vite.js');
  run(process.execPath,[vite,'build','--config','vite.open.config.ts','--mode','production'],{cwd:openDir});
  run(process.execPath,['tools/build-workers.mjs'],{env:{...process.env,AITAB_WORKERS_OUTPUT:'artifacts/local-preview-web'}});
  compose('up','-d','--wait','postgres');
  const container = compose('ps','-q','postgres');
  if (!/^[0-9a-f]{12,64}$/.test(container)) throw Error('Cannot identify dedicated local PostgreSQL container');
  run(process.execPath,['tools/pg-migrate.mjs','--container',container,'--db','aitab_local_preview']);
  compose('up','-d','--force-recreate','--no-deps','--wait','--wait-timeout','200','node');
  compose('up','-d','--no-deps','--wait','ingress');
  console.log('Web/Creator/API http://localhost:19442/  Runtime http://127.0.0.1:19443/  Open http://open.localhost:19444/local-login');
}
