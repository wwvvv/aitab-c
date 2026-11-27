import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { createRuntime } from '../src/runtime.mjs'
import { startLocalServer } from '../src/local-server.mjs'
import { loadNativeDelivery, loadInitialDesktop } from '../src/native.mjs'

test('original delivery 593 real HTTP responses + independent PG login/save/restore/logout',async()=>{
  const directory=resolve(process.env.DDLI_LITE_TEST_NATIVE_STAGE)
  const manifest=JSON.parse(await readFile(join(directory,'native-delivery.json'),'utf8'))
  assert.equal(manifest.origin,'http://127.0.0.1:18138')
  const database=new URL(process.env.DDLI_LITE_TEST_DB)
  assert.equal(database.hostname,'127.0.0.1');assert.equal(database.pathname,'/ddli_lite_fixture')
  const initialDesktop=await loadInitialDesktop(fileURLToPath(new URL('../../itab-probe/native-defaults.json',import.meta.url)))
  const nativeHandler=await loadNativeDelivery({directory,origin:manifest.origin})
  const runtime=await createRuntime({initialDesktop,env:{DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:manifest.origin,
    DDLI_LITE_DATABASE_URL:process.env.DDLI_LITE_TEST_DB,DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex')}})
  const admin=new pg.Pool({connectionString:process.env.DDLI_LITE_TEST_ADMIN,max:1})
  let local
  try{
    local=await startLocalServer({runtime,nativeHandler,port:0})

    for(const item of manifest.requests){
      const response=await fetch(local.url+item.url)
      assert.equal(response.status,item.status,'native status '+item.url)
      const bytes=Buffer.from(await response.arrayBuffer())
      assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,'native bytes '+item.url)
    }
    assert.equal(manifest.requests.length,593)
    const templateResponse=await fetch(local.url+'/catalog/desktop-template')
    const template=(await templateResponse.json()).data
    assert.equal(template.navConfig.length,initialDesktop.navConfig.length)
    const password=randomBytes(24).toString('base64url')
    await admin.query(`INSERT INTO aitab_lite.members(id,username,password_hash) VALUES('native-fixture','native-fixture',$1)`,[await bcrypt.hash(password,12)])
    const common={origin:manifest.origin,'x-dtab-client':'newtab-v1','content-type':'application/json'}
    const login=await fetch(local.url+'/dtab/auth/login',{method:'POST',headers:common,body:JSON.stringify({username:'native-fixture',password})})
    assert.equal(login.status,200)
    const cookie=login.headers.get('set-cookie').split(';')[0],identity=(await login.json()).data
    const headers={...common,cookie,'x-dtab-csrf':identity.csrfToken}
    const read=async()=>{const r=await fetch(local.url+'/dtab/desktop',{headers:{cookie}});assert.equal(r.status,200);return(await r.json()).data}
    const first=await read()
    assert.equal(first.desktop.templateVersion,template.version)
    assert.deepEqual(first.desktop.navConfig,initialDesktop.navConfig)
    const desktop={...first.desktop,baseConfig:{...first.desktop.baseConfig,liteFixtureMarker:'saved-over-http'}}
    const saved=await fetch(local.url+'/dtab/desktop',{method:'PUT',headers,body:JSON.stringify({expectedRevision:0,desktop})})
    assert.equal(saved.status,200);await saved.arrayBuffer()
    const restored=await read()
    assert.equal(restored.revision,1);assert.equal(restored.desktop.baseConfig.liteFixtureMarker,'saved-over-http')
    const intent={kind:'icon',expectedRevision:1,requestId:randomUUID(),templateVersion:template.version,templateContentHash:template.contentHash}
    for(const replayed of [false,true]){
      const reset=await fetch(local.url+'/dtab/desktop/reset',{method:'POST',headers,body:JSON.stringify(intent)})
      assert.equal(reset.status,200)
      const result=(await reset.json()).data
      assert.equal(result.revision,2);assert.equal(result.reset.replayed,replayed)
      assert.equal(result.desktop.baseConfig.liteFixtureMarker,'saved-over-http')
    }
    const logout=await fetch(local.url+'/dtab/auth/logout',{method:'POST',headers})
    assert.equal(logout.status,200);await logout.arrayBuffer()
    const stale=await fetch(local.url+'/dtab/desktop',{headers:{cookie}})
    assert.equal(stale.status,401);await stale.arrayBuffer()
  }finally{if(local)await local.close();await runtime.close();await admin.end()}
})
