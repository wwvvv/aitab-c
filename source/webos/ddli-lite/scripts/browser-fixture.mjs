import { fileURLToPath } from 'node:url'
import { writeFile, unlink, access } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { createRuntime } from '../src/runtime.mjs'
import { startLocalServer } from '../src/local-server.mjs'
import { loadNativeDelivery, loadInitialDesktop } from '../src/native.mjs'
// This entry is test-only: reject non-loopback or existing application databases.
if(process.env.DDLI_LITE_BROWSER_FIXTURE!=='1')throw Error('Explicit browser fixture mode required')
for(const value of [process.env.DDLI_LITE_TEST_ADMIN,process.env.DDLI_LITE_TEST_DB]){
  const url=new URL(value)
  if(url.hostname!=='127.0.0.1'||url.pathname!=='/ddli_lite_fixture')throw Error('Disposable local fixture database required')
}
const admin=new pg.Pool({connectionString:process.env.DDLI_LITE_TEST_ADMIN,max:1})
const credential=new URL('../.artifacts/browser-password.local',import.meta.url)
const stop=new URL('../.artifacts/browser-stop',import.meta.url)
let runtime,local
try {
  await unlink(stop).catch(()=>{})
  const password=randomBytes(24).toString('base64url')
  await admin.query('INSERT INTO aitab_lite.members(id,username,password_hash) VALUES($1,$1,$2)', ['browser-fixture',await bcrypt.hash(password,12)])
  await writeFile(credential,password,{mode:0o600})
  const initialDesktop=await loadInitialDesktop(fileURLToPath(new URL('../../itab-probe/native-defaults.json',import.meta.url)))
  runtime=await createRuntime({initialDesktop,env:{DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18138',DDLI_LITE_DATABASE_URL:process.env.DDLI_LITE_TEST_DB,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')}})
  const nativeHandler=await loadNativeDelivery({directory:process.env.DDLI_LITE_TEST_NATIVE_STAGE,origin:'http://127.0.0.1:18138'})
  local=await startLocalServer({runtime,nativeHandler,port:18138})
  console.log('Browser fixture ready: http://127.0.0.1:18138; user browser-fixture; bounded 30 minutes; stop via .artifacts/browser-stop')
  const deadline=Date.now()+30*60*1000
  while(Date.now()<deadline){try{await access(stop);break}catch{};await new Promise(r=>setTimeout(r,1000))}
  const rows=await admin.query('SELECT kind,revision FROM aitab_lite.documents WHERE owner_id=$1',['browser-fixture'])
  console.log('Persisted document revisions:',JSON.stringify(rows.rows))
} finally {
  if(local)await local.close();if(runtime)await runtime.close();await admin.end();await unlink(credential).catch(()=>{});await unlink(stop).catch(()=>{})
}
