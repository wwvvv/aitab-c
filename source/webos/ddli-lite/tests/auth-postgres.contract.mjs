import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import bcrypt from 'bcryptjs'
import pg from 'pg'
import { createAuth } from '../src/auth.mjs'
import { createAuthHandler } from '../src/auth-handler.mjs'
import { createDocuments, sessionHash } from '../src/documents.mjs'
import { createDocumentHandler } from '../src/handler.mjs'

const database = process.env.DDLI_LITE_TEST_DB
if (!database) throw Error('Use isolated test-postgres runner')
const url = new URL(database)
if (url.hostname !== '127.0.0.1' || url.pathname !== '/ddli_lite_fixture') throw Error('Fixture database required')
const pool = new pg.Pool({ connectionString: database, max: 6, application_name: 'ddli-lite-auth-contract' })
const admin = new pg.Pool({ connectionString: process.env.DDLI_LITE_TEST_ADMIN, max: 2 })
after(async () => { await pool.end(); await admin.end() })

test('real PG18 authentication + native HTTP contracts', async t => {
  const password = randomBytes(24).toString('base64url'), hash = await bcrypt.hash(password, 12)
  for (const id of ['login-a','login-b','rate-user','disabled-user'])
    await admin.query(`INSERT INTO aitab_lite.members(id,username,password_hash,nickname,email)
      VALUES($1,$1,$2,'Fixture','')`, [id,hash])
  const auth = createAuth({pool}), other = createAuth({pool}), documents = createDocuments(pool)
  const origin = 'https://itab.example.invalid', csrfSecret = randomBytes(32).toString('hex')
  const initialDesktop = {schemaVersion:1,navConfig:[],baseConfig:{}}
  const authHandler = createAuthHandler({auth,origin,csrfSecret})
  const documentHandler = createDocumentHandler({documents,origin,csrfSecret,initialDesktop})
  const server = createServer(async (req,res) => {
    try {
      const request = new Request(origin+req.url,{method:req.method,headers:req.headers,
        ...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})})
      const response = await (req.url.startsWith('/dtab/auth/')?authHandler:documentHandler)(request)
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))
    } catch { res.writeHead(500);res.end() }
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const address = `http://127.0.0.1:${server.address().port}`
  async function http(path,{method='GET',body,cookie,csrf,requestOrigin=origin}={}) {
    const response = await fetch(address+path,{method,headers:{origin:requestOrigin,'x-dtab-client':'newtab-v1',
      ...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...(csrf?{'x-dtab-csrf':csrf}:{})},
      ...(body?{body:JSON.stringify(body)}:{})})
    return {status:response.status,headers:response.headers,data:await response.json()}
  }
  let a,b,cookieA,cookieB,tokenA
  try {
    await t.test('login gate and generic invalid credentials',async()=>{
      assert.equal((await http('/dtab/auth/login',{method:'POST',body:{username:'login-a',password},requestOrigin:'https://bad.invalid'})).status,403)
      assert.equal((await http('/dtab/auth/login',{method:'POST',body:{username:'login-a',password:'incorrect-fixture'}})).status,401)
    })
    await t.test('login native DTO, secure cookie, no clear token stored',async()=>{
      a=await http('/dtab/auth/login',{method:'POST',body:{username:'login-a',password}})
      b=await http('/dtab/auth/login',{method:'POST',body:{username:'login-b',password}})
      assert.equal(a.status,200);assert.equal(b.status,200)
      for(const result of [a,b]){
        const cookie=result.headers.get('set-cookie')
        assert.ok(cookie.includes('HttpOnly')&&cookie.includes('SameSite=Strict')&&cookie.includes('Secure')&&cookie.includes('Path=/dtab'))
        assert.equal(result.data.data.authenticated,true)
        assert.equal(typeof result.data.data.csrfToken,'string')
        assert.equal(result.headers.get('cache-control'),'private, no-store')
      }
      cookieA=a.headers.get('set-cookie').split(';')[0];cookieB=b.headers.get('set-cookie').split(';')[0]
      tokenA=cookieA.slice(cookieA.indexOf('=')+1)
      assert.equal((await admin.query('SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$1',[tokenA])).rowCount,0)
      assert.equal((await admin.query('SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$1',[sessionHash(tokenA)])).rowCount,1)
    })
    await t.test('session refresh read and cross-user desktop isolation',async()=>{
      assert.equal((await http('/dtab/auth/session',{cookie:cookieA})).status,200)
      const write=await http('/dtab/desktop',{method:'PUT',cookie:cookieA,csrf:a.data.data.csrfToken,
        body:{expectedRevision:0,desktop:initialDesktop}})
      assert.equal(write.status,200)
      assert.equal((await http('/dtab/desktop',{cookie:cookieA})).data.data.revision,1)
      assert.equal((await http('/dtab/desktop',{cookie:cookieB})).data.data.revision,0)
    })
    await t.test('logout requires CSRF and invalidates actual old cookie',async()=>{
      assert.equal((await http('/dtab/auth/logout',{method:'POST',cookie:cookieA})).status,403)
      assert.equal((await http('/dtab/auth/logout',{method:'POST',cookie:cookieA,csrf:a.data.data.csrfToken})).status,200)
      assert.equal((await http('/dtab/auth/session',{cookie:cookieA})).status,401)
      assert.equal((await http('/dtab/desktop',{cookie:cookieA})).status,401)
      assert.equal((await http('/dtab/desktop',{method:'PUT',cookie:cookieA,csrf:a.data.data.csrfToken,
        body:{expectedRevision:1,desktop:initialDesktop}})).status,401)
      assert.equal((await http('/dtab/auth/session',{cookie:cookieB})).status,200)
    })
    await t.test('login admission is shared across separate factory instances',async()=>{
      for(let i=0;i<5;i++)await assert.rejects((i%2?auth:other).login('rate-user','incorrect'),e=>e.status===401)
      await assert.rejects(other.login('rate-user',password),e=>e.status===429)
    })
    await t.test('disable committed before a waiting write rejects write',async()=>{
      const login=await auth.login('disabled-user',password)
      const lock=await admin.connect()
      try{
        await lock.query('BEGIN')
        await lock.query("UPDATE aitab_lite.members SET disabled=true WHERE id='disabled-user'")
        const pending=documents.write(login.token,'desktop',0,initialDesktop)
        const rejected=assert.rejects(pending,e=>e.status===401)
        let waiting=false
        for(let i=0;i<100;i++){
          const r=await admin.query("SELECT 1 FROM pg_stat_activity WHERE application_name='ddli-lite-auth-contract' AND wait_event_type='Lock'")
          if(r.rowCount){waiting=true;break}
          await new Promise(resolve=>setTimeout(resolve,10))
        }
        await lock.query('COMMIT')
        await rejected
        assert.ok(waiting,'actual PostgreSQL lock wait observed')
        assert.equal(await auth.session(login.token),null)
        await assert.rejects(auth.login('disabled-user',password),e=>e.status===401)
      }finally{await lock.query('ROLLBACK');lock.release()}
    })
    await t.test('no public registration or password-reset implementation silently opens',async()=>{
      for(const path of ['/dtab/auth/register','/dtab/auth/reset'])assert.equal((await http(path,{method:'POST'})).status,404)
    })
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
})
