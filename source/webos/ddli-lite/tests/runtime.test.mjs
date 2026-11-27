import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { get } from 'node:http'
import { buildConfig } from '../src/config.mjs'
import { createRuntime, createMakersHandler } from '../src/runtime.mjs'
import { startLocalServer } from '../src/local-server.mjs'

const env = () => ({ DDLI_LITE_MODE: 'makers', DDLI_LITE_ORIGIN: 'https://itab.example.invalid',
  DDLI_LITE_DATABASE_URL: 'postgresql://fixture:fixture-only@db.example.invalid:5432/ddli_lite_fixture',
  DDLI_LITE_CSRF_SECRET: 'fixture-only-not-deployment-secret-1234567890' })
const desktop = { schemaVersion: 1, navConfig: [], baseConfig: {} }

test('runtime exposes public site fields and link redirects independently of member authentication',async()=>{
 const basics={name:'本站',icon:'',description:'说明',helpUrl:'https://example.com/help',contactUrl:''},queries=[];
 class Pool extends EventEmitter {
  async query(sql){queries.push(sql);if(sql==='SHOW server_version_num')return {rows:[{server_version_num:'180006'}]};
   if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:2}]};
   if(sql==='SELECT site_basics FROM aitab_lite.site_settings WHERE singleton')return {rows:[{site_basics:basics}]};
   throw Error('Unexpected query');}
  connect(){throw Error('Public metadata must not require a login');}
  async end(){}
 }
 const runtime=await createRuntime({env:env(),Pool,initialDesktop:desktop});
 try{
  const response=await runtime.handle(new Request(env().DDLI_LITE_ORIGIN+'/dtab/site-settings'));
  assert.deepEqual((await response.json()).data,basics);
  const help=await runtime.handle(new Request(env().DDLI_LITE_ORIGIN+'/dtab/site/help'));
  assert.equal(help.status,302);assert.equal(help.headers.get('location'),basics.helpUrl);
  assert.ok(queries.every(sql=>sql.startsWith('SELECT ')||sql.startsWith('SHOW ')));
 }finally{await runtime.close();}
});

test('V2 opt-in checks all table shapes without DDL and registers guarded routes',async()=>{
 const queries=[];let ended=0;
 class Pool extends EventEmitter {
  async query(sql){queries.push(sql);if(sql==='SHOW server_version_num')return {rows:[{server_version_num:'180006'}]};
   if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:2}]};
   if(sql.endsWith(' LIMIT 0'))return {rows:[]};throw Error('Unexpected query');}
  connect(){throw Error('Anonymous request must not connect');}
  async end(){ended++;}
 }
 const runtime=await createRuntime({env:env(),Pool,initialDesktop:desktop,notesV2:true});
 assert.equal(queries.filter(sql=>sql.endsWith(' LIMIT 0')).length,3);
 assert.ok(queries.every(sql=>sql.startsWith('SELECT ')||sql.startsWith('SHOW ')));
 const response=await runtime.handle(new Request(env().DDLI_LITE_ORIGIN+'/dtab/notes/sync',{method:'POST',headers:{origin:env().DDLI_LITE_ORIGIN,'x-dtab-client':'newtab-v1','content-type':'application/json'},body:'{"since":0}'}));
 assert.equal(response.status,401);await runtime.close();assert.equal(ended,1);
});
test('V2 opt-in with missing tables fails closed and closes its pool',async()=>{
 let ended=0;
 class Pool extends EventEmitter {
  async query(sql){if(sql==='SHOW server_version_num')return {rows:[{server_version_num:'180006'}]};
   if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:2}]};throw Error('missing V2 tables');}
  async end(){ended++;}
 }
 await assert.rejects(createRuntime({env:env(),Pool,initialDesktop:desktop,notesV2:true}),/missing V2/);assert.equal(ended,1);
});
test('Makers configuration sets explicit bounded pool and verified TLS', () => {
  const before = process.env.DDLI_LITE_MODE
  const config = buildConfig(env())
  assert.equal(config.poolOptions.max, 2)
  assert.equal(config.poolOptions.application_name, 'ddli-aitab-lite')
  assert.equal(config.poolOptions.ssl.rejectUnauthorized, true)
  assert.equal(typeof config.poolOptions.ssl.checkServerIdentity, 'function')
  assert.equal(config.poolOptions.database, 'ddli_lite_fixture')
  assert.equal(config.poolOptions.host, 'db.example.invalid')
  assert.equal(process.env.DDLI_LITE_MODE, before)
})
test('ambiguous configuration and legacy database names fail closed', () => {
  for (const overrides of [
    { DDLI_LITE_MODE: undefined }, { DDLI_LITE_ORIGIN: 'http://itab.example.invalid' },
    { DDLI_LITE_ORIGIN: 'https://itab.example.invalid/' }, { DDLI_LITE_CSRF_SECRET: 'short' },
    { DDLI_LITE_DATABASE_URL: env().DDLI_LITE_DATABASE_URL.replace('ddli_lite_fixture', 'dalios_test') },
    { DDLI_LITE_DATABASE_URL: env().DDLI_LITE_DATABASE_URL + '?sslmode=disable' },
    { DDLI_LITE_DATABASE_URL: env().DDLI_LITE_DATABASE_URL.replace('db.example.invalid', '127.0.0.1') },
    { DDLI_LITE_DB_POOL_MAX: '5' }, { DDLI_LITE_DB_POOL_MAX: '02' },
    { DDLI_LITE_DB_CA: 'bad' },
  ]) assert.throws(() => buildConfig({ ...env(), ...overrides }))
})
test('HTTP/TLS exception requires explicit local mode and loopback DB/origin', () => {
  const local = { ...env(), DDLI_LITE_MODE: 'local', DDLI_LITE_ORIGIN: 'http://127.0.0.1:18138',
    DDLI_LITE_DATABASE_URL: env().DDLI_LITE_DATABASE_URL.replace('db.example.invalid', '127.0.0.1') }
  assert.equal(buildConfig(local).poolOptions.ssl, false)
  assert.throws(() => buildConfig({ ...local, DDLI_LITE_ORIGIN: 'http://example.invalid' }))
  assert.throws(() => buildConfig({ ...local, DDLI_LITE_DATABASE_URL: env().DDLI_LITE_DATABASE_URL }))
})
test('missing defaults opens no pool; readiness failure ends pool and performs no DDL', async () => {
  let constructed = 0, ended = 0
  class Pool extends EventEmitter {
    constructor() { super(); constructed++ }
    query(sql) { assert.equal(sql, 'SHOW server_version_num'); throw Error('fixture') }
    async end() { ended++ }
  }
  await assert.rejects(createRuntime({ env: env(), Pool }), /DEFAULTS_REQUIRED/)
  assert.equal(constructed, 0)
  await assert.rejects(createRuntime({ env: env(), Pool, initialDesktop: desktop }))
  assert.equal(ended, 1)
})
test('ready runtime composes auth/document routes without DDL and closes once', async () => {
  const queries = []
  let ended = 0
  class Pool extends EventEmitter {
    async query(sql) {
      queries.push(sql)
      if (sql === 'SHOW server_version_num') return { rows: [{ server_version_num: '180006' }] }
      if (sql === 'SELECT version FROM aitab_lite.schema_version') return { rows: [{ version: 2 }] }
      throw Error('Unexpected database operation')
    }
    connect() { throw Error('Anonymous request must not connect') }
    async end() { ended++ }
  }
  const runtime = await createRuntime({ env: env(), Pool, initialDesktop: desktop })
  assert.equal((await runtime.handle(new Request('https://internal.invalid/dtab/auth/session'))).status, 401)
  assert.equal((await runtime.handle(new Request('https://internal.invalid/dtab/desktop'))).status, 401)
  assert.deepEqual(queries, ['SHOW server_version_num', 'SELECT version FROM aitab_lite.schema_version'])
  await Promise.all([runtime.close(), runtime.close()])
  assert.equal(ended, 1)
  assert.equal((await runtime.handle(new Request('https://internal.invalid/dtab/desktop'))).status, 503)
})
test('Makers concurrent requests reuse one runtime; env changes and local mode reject', async () => {
  let created = 0, closed = 0
  const handler = createMakersHandler({ initialDesktop: desktop, runtimeFactory: async () => {
    created++
    await new Promise(resolve => setTimeout(resolve, 5))
    return { handle: async () => new Response('fixture'), close: async () => { closed++ } }
  } })
  const request = () => new Request('https://internal.invalid/dtab/auth/session')
  const responses = await Promise.all([1, 2, 3].map(() => handler({ env: env(), request: request() })))
  assert.ok(responses.every(response => response.status === 200))
  assert.equal(created, 1)
  assert.equal((await handler({ env: { ...env(), DDLI_LITE_CSRF_SECRET: 'changed-fixture-secret-value-1234567890' }, request: request() })).status, 503)
  assert.equal((await handler({ env: { ...env(), DDLI_LITE_MODE: 'local' }, request: request() })).status, 503)
  await Promise.all([handler.close(), handler.close()])
  assert.equal(closed, 1)
  assert.equal((await handler({ env: env(), request: request() })).status, 503)
})
test('failed Makers initialization may retry without leaking error details', async () => {
  let attempts = 0
  const handler = createMakersHandler({ runtimeFactory: async () => {
    if (++attempts === 1) throw Error('fixture-private-detail')
    return { handle: () => new Response('ok'), close: async () => {} }
  } })
  const context = () => ({ env: env(), request: new Request('https://internal.invalid/dtab/desktop') })
  const failed = await handler(context())
  assert.equal(failed.status, 503)
  assert.ok(!(await failed.text()).includes('fixture-private-detail'))
  assert.equal((await handler(context())).status, 200)
  await handler.close()
})
test('local server exposes only loopback and composes native and API handlers', async () => {
  const runtime = { config: { mode: 'local', origin: 'http://127.0.0.1:18138' },
    handle: async request => Response.json({ path: new URL(request.url).pathname }) }
  await assert.rejects(startLocalServer({ runtime, host: '0.0.0.0' }))
  const local = await startLocalServer({ runtime, port: 0, nativeHandler: async () => new Response('original-adapter-fixture') })
  try {
    assert.deepEqual(await (await fetch(local.url + '/dtab/desktop')).json(), { path: '/dtab/desktop' })
    assert.equal(await (await fetch(local.url + '/')).text(), 'original-adapter-fixture')
    const rejected = await new Promise((resolve, reject) => {
      get(local.url + '/dtab/desktop', { headers: { host: 'attacker.invalid' } }, response => {
        response.resume(); response.on('end', () => resolve(response))
      }).on('error', reject)
    })
    assert.equal(rejected.statusCode, 403)
    assert.equal(rejected.headers['cache-control'], 'no-store')
  } finally { await local.close() }
})

test('history requires explicit V2 opt-in, reads table shapes only and routes all guarded actions',async()=>{
 let constructed=0,ended=0;const queries=[];
 class Pool extends EventEmitter {
  constructor(){super();constructed++;}
  async query(sql){queries.push(sql);if(sql==='SHOW server_version_num')return {rows:[{server_version_num:'180006'}]};
   if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:2}]};
   if(sql.endsWith(' LIMIT 0'))return {rows:[]};throw Error('Unexpected query');}
  connect(){throw Error('Anonymous request must not connect');}
  async end(){ended++;}
 }
 for(const options of [{historyRestore:true},{historyRestore:'true',notesV2:true}])await assert.rejects(createRuntime({env:env(),Pool,initialDesktop:desktop,...options}),/HISTORY_REQUIRES_NOTES_V2/);
 assert.equal(constructed,0);
 const runtime=await createRuntime({env:env(),Pool,initialDesktop:desktop,notesV2:true,historyRestore:true});
 assert.equal(queries.filter(sql=>sql.endsWith(' LIMIT 0')).length,5);
 assert.ok(queries.every(sql=>sql.startsWith('SELECT ')||sql.startsWith('SHOW ')));
 for(const action of ['list','create','preview','restore','receipt']){
  const response=await runtime.handle(new Request(env().DDLI_LITE_ORIGIN+'/dtab/history/'+action,{method:'POST',headers:{origin:env().DDLI_LITE_ORIGIN,'x-dtab-client':'newtab-v1','content-type':'application/json'},body:'{}'}));
  assert.equal(response.status,401);
 }
 await runtime.close();assert.equal(ended,1);
});

test('history disabled performs no history queries; missing schema fails startup without migration',async()=>{
 for(const enabled of [false,true]){
  let ended=0;const queries=[];
  class Pool extends EventEmitter {
   async query(sql){queries.push(sql);if(sql==='SHOW server_version_num')return {rows:[{server_version_num:'180006'}]};
    if(sql==='SELECT version FROM aitab_lite.schema_version')return {rows:[{version:2}]};
    if(sql.includes('aitab_lite.history_'))throw Error('missing history tables');
    if(sql.endsWith(' LIMIT 0'))return {rows:[]};throw Error('Unexpected query');}
   connect(){throw Error('Disabled route must not connect');}
   async end(){ended++;}
  }
  const pending=createRuntime({env:env(),Pool,initialDesktop:desktop,notesV2:true,historyRestore:enabled});
  if(enabled)await assert.rejects(pending,/missing history tables/);
  else {const runtime=await pending;assert.equal((await runtime.handle(new Request(env().DDLI_LITE_ORIGIN+'/dtab/history/list'))).status,503);assert.ok(!queries.some(sql=>sql.includes('history_')));await runtime.close();}
  assert.equal(ended,1);assert.ok(queries.every(sql=>sql.startsWith('SELECT ')||sql.startsWith('SHOW ')));
 }
});

test('history container opt-in is confined to isolated database namespace and exact local origin',()=>{
 const local={...env(),DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18149',DDLI_LITE_CONTAINER:'history',DDLI_LITE_DATABASE_URL:'postgresql://fixture:fixture-only@ddlitab-db:5432/ddli_lite_historyui_1793521243063_f470b5'};
 assert.equal(buildConfig(local).container,true);
 for(const overrides of [{DDLI_LITE_ORIGIN:'http://127.0.0.1:18148'},{DDLI_LITE_MODE:'makers'},{DDLI_LITE_CONTAINER:'1'},{DDLI_LITE_DATABASE_URL:local.DDLI_LITE_DATABASE_URL.replace('ddli_lite_historyui_1793521243063_f470b5','ddli_lite_2331')},{DDLI_LITE_DATABASE_URL:local.DDLI_LITE_DATABASE_URL.replace('ddlitab-db','other-db')}])assert.throws(()=>buildConfig({...local,...overrides}));
});
