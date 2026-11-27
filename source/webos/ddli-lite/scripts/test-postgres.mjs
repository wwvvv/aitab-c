import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import pg from 'pg'

// Own container only, new tmpfs data, random loopback port; never load .env.
const name='ddli-lite-test-'+randomBytes(6).toString('hex')
const password=randomBytes(32).toString('hex')
function docker(args,env=process.env){
  const result=spawnSync('docker',args,{encoding:'utf8',env,timeout:60000})
  if(result.status!==0)throw Error('Isolated Docker command failed: '+args[0])
  return result.stdout.trim()
}
let created=false,admin
try{
  docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=lite-disposable-test',
    '-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw',
    '-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=ddli_lite_fixture','postgres:18.6-alpine'],
    {...process.env,POSTGRES_PASSWORD:password})
  created=true
  const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1]
  if(!port)throw Error('Expected loopback binding')
  const adminUrl=`postgresql://postgres:${password}@127.0.0.1:${port}/ddli_lite_fixture`
  admin=new pg.Pool({connectionString:adminUrl,connectionTimeoutMillis:1000})
  let ready=false
  for(let i=0;i<40;i++){
    try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(r=>setTimeout(r,500))}
  }
  if(!ready)throw Error('Isolated PostgreSQL did not become ready')
  await admin.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'))
  for(const migration of ['003-admin.sql','004-notes-v2.sql','005-history.sql','013-ai-usage.sql','021-sync.sql','022-billing.sql'])
    await admin.query(await readFile(new URL('../migrations/'+migration,import.meta.url),'utf8'))
  await admin.query("INSERT INTO aitab_lite.members(id) VALUES('points-retirement-fixture'); INSERT INTO aitab_lite.ai_accounts(owner_id,used) VALUES('points-retirement-fixture',17); INSERT INTO aitab_lite.billing_wallets(owner_id,available_units) VALUES('points-retirement-fixture',42)")
  await admin.query(await readFile(new URL('../migrations/023-retire-points.sql',import.meta.url),'utf8'))
  // Random hex fixture password cannot contain SQL delimiters; never printed.
  await admin.query(`CREATE ROLE lite_runtime LOGIN PASSWORD '${password}'`)
  await admin.query(`GRANT USAGE ON SCHEMA aitab_lite TO lite_runtime;
    GRANT SELECT ON ALL TABLES IN SCHEMA aitab_lite TO lite_runtime;
    -- PostgreSQL row-locking SELECT requires UPDATE privilege on a column.
    -- Account lifecycle/profile writes; no session identity/expiry/token writes.
    GRANT UPDATE(disabled,password_hash,nickname) ON aitab_lite.members TO lite_runtime;
    GRANT UPDATE(revoked) ON aitab_lite.sessions TO lite_runtime;
    GRANT INSERT ON aitab_lite.sessions TO lite_runtime;
    GRANT INSERT,UPDATE,DELETE ON aitab_lite.login_buckets TO lite_runtime;
    GRANT INSERT,UPDATE ON aitab_lite.documents TO lite_runtime;
    GRANT INSERT,UPDATE,DELETE ON aitab_lite.notes_state,aitab_lite.notes_v2 TO lite_runtime;
    GRANT INSERT,DELETE ON aitab_lite.notes_receipts,aitab_lite.history_snapshots,aitab_lite.history_receipts,aitab_lite.sync_receipts TO lite_runtime;
    GRANT UPDATE(used,reserved) ON aitab_lite.ai_accounts TO lite_runtime;
    GRANT UPDATE(status,input_tokens,output_tokens,settled_at) ON aitab_lite.ai_runs TO lite_runtime`)
  const contracts=['tests/postgres.contract.mjs','tests/auth-postgres.contract.mjs','tests/runtime-postgres.contract.mjs']
  if(process.env.DDLI_LITE_TEST_NATIVE_STAGE) contracts.push('tests/native-postgres.contract.mjs')
  if(process.env.DDLI_LITE_FUNCTIONAL_NATIVE_STAGE) contracts.push('tests/functional-browser.contract.mjs')
  const result=spawnSync(process.execPath,process.env.DDLI_LITE_BROWSER_FIXTURE==='1'?['scripts/browser-fixture.mjs']:['--test','--test-concurrency=1',...contracts],{
    cwd:new URL('..',import.meta.url),stdio:'inherit',timeout:process.env.DDLI_LITE_BROWSER_FIXTURE==='1'?1900000:process.env.DDLI_LITE_FUNCTIONAL_NATIVE_STAGE?400000:120000,
    env:{...process.env,DDLI_LITE_TEST_DB:adminUrl.replace('postgres:','lite_runtime:'),DDLI_LITE_TEST_ADMIN:adminUrl},
  })
  process.exitCode=result.status===0?0:1
}catch{
  console.error('Isolated PostgreSQL verification failed; no existing database was used')
  process.exitCode=1
}finally{
  if(process.env.DDLI_LITE_BROWSER_FIXTURE==='1'){
    await unlink(new URL('../.artifacts/browser-password.local',import.meta.url)).catch(()=>{})
    await unlink(new URL('../.artifacts/browser-stop',import.meta.url)).catch(()=>{})
  }
  if(admin)await admin.end()
  if(created){
    try{docker(['rm','-f',name]);console.log('Disposable PG18 container removed; tmpfs data discarded')}
    catch{console.error('Cleanup failed for '+name);process.exitCode=1}
  }
}
