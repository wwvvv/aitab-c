import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import pg from 'pg'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { createDocuments, sessionHash } from '../src/documents.mjs'
import { createDocumentHandler } from '../src/handler.mjs'
import { createDatabasePool } from '../vendor/dalios/databaseLifecycle.js'
import { csrfFor } from '../../ddli-api/src/lib/contracts.mjs'

if (!process.env.DDLI_LITE_TEST_DB) throw Error('Use npm run test:postgres; never supply an existing database')
const connectionString=process.env.DDLI_LITE_TEST_DB
const url=new URL(connectionString)
if(url.hostname!=='127.0.0.1'||url.pathname!=='/ddli_lite_fixture')throw Error('Isolated loopback fixture required')
const pool=createDatabasePool(pg.Pool,{connectionString,max:4},()=>{})
const admin=new pg.Pool({connectionString:process.env.DDLI_LITE_TEST_ADMIN,max:1})
const documents=createDocuments(pool)
const a='a'.repeat(43),b='b'.repeat(43), revoked='r'.repeat(43), expired='e'.repeat(43)
const desktop={schemaVersion:1,navConfig:[],baseConfig:{theme:'fixture'}}
after(async()=>{await pool.end();await admin.end()})

test('actual PG18: sessions, A/B isolation, concurrent CAS, rollback and HTTP',async t=>{
  assert.equal(Number((await admin.query('SHOW server_version_num')).rows[0].server_version_num)>=180000,true)
  await admin.query("INSERT INTO aitab_lite.members(id) VALUES('a'),('b')")
  for(const [token,owner,isRevoked,delta] of [[a,'a',false,3600],[b,'b',false,3600],[revoked,'a',true,3600],[expired,'a',false,-60]])
    await admin.query(`INSERT INTO aitab_lite.sessions VALUES($1,$2,now()+$3*interval '1 second',$4)`,[sessionHash(token),owner,delta,isRevoked])
  await t.test('runtime role cannot perform DDL',async()=>{
    await assert.rejects(pool.query('CREATE TABLE aitab_lite.forbidden(id int)'),e=>e.code==='42501')
    await assert.rejects(pool.query("UPDATE aitab_lite.sessions SET expires_at=now()+interval '1 year'"),e=>e.code==='42501')
    await assert.rejects(pool.query("UPDATE aitab_lite.members SET id='changed' WHERE id='a'"),e=>e.code==='42501')
  })
  await t.test('missing row and independent users',async()=>{
    assert.equal((await documents.read(a,'desktop')).stored,null)
    assert.equal((await documents.write(a,'desktop',0,desktop)).revision,1)
    assert.equal((await documents.read(b,'desktop')).stored,null)
  })
  await t.test('two writers produce one success and one conflict',async()=>{
    const results=await Promise.all([documents.write(a,'desktop',1,desktop),documents.write(a,'desktop',1,desktop)])
    assert.equal(results.filter(x=>x.revision===2).length,1)
    assert.equal(results.filter(x=>x.conflict).length,1)
  })
  await t.test('two first writes do not silently overwrite',async()=>{
    const results=await Promise.all([documents.write(b,'desktop',0,desktop),documents.write(b,'desktop',0,desktop)])
    assert.equal(results.filter(x=>x.revision===1).length,1)
    assert.equal(results.filter(x=>x.conflict).length,1)
  })
  await t.test('expired and revoked sessions reject both read and write',async()=>{
    for(const token of [revoked,expired,'u'.repeat(43)]){
      await assert.rejects(documents.read(token,'desktop'),e=>e.status===401)
      await assert.rejects(documents.write(token,'desktop',2,desktop),e=>e.status===401)
    }
    assert.equal((await documents.read(a,'desktop')).stored.revision,2)
  })
  await t.test('expiry is rechecked after waiting on a session row lock',async()=>{
    const token='z'.repeat(43),hash=sessionHash(token)
    await admin.query(`INSERT INTO aitab_lite.sessions VALUES($1,'b',clock_timestamp()+interval '1 second',false)`,[hash])
    const lock=await admin.connect()
    try{
      await lock.query('BEGIN')
      await lock.query('SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$1 FOR UPDATE',[hash])
      const rejection=assert.rejects(documents.write(token,'desktop',1,desktop),e=>e.status===401)
      await new Promise(resolve=>setTimeout(resolve,1200))
      await lock.query('COMMIT')
      await rejection
      assert.equal((await documents.read(b,'desktop')).stored.revision,1)
    }finally{await lock.query('ROLLBACK');lock.release()}
  })
  await t.test('actual loopback HTTP with PostgreSQL and CSRF',async()=>{
    const origin='https://itab.example.invalid',csrfSecret='fixture-only-csrf-secret-not-for-deploy'
    const handle=createDocumentHandler({documents,origin,csrfSecret,initialDesktop:desktop})
    // Test-only HTTP host; production platform owns Request construction.
    const server=createServer(async(req,res)=>{
      try{
        const request=new Request(origin+req.url,{method:req.method,headers:req.headers,
          ...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})})
        const response=await handle(request)
        res.writeHead(response.status,Object.fromEntries(response.headers))
        res.end(Buffer.from(await response.arrayBuffer()))
      }catch{res.writeHead(500);res.end()}
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    try{
      const address=`http://127.0.0.1:${server.address().port}/dtab/desktop`
      const make=()=>fetch(address,{method:'PUT',headers:{origin,
        'content-type':'application/json','x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(a,csrfSecret),
        cookie:'ddli_web_token='+a},body:JSON.stringify({expectedRevision:2,desktop})})
      const first=await make();assert.equal(first.status,200);await first.arrayBuffer()
      const second=await make();assert.equal(second.status,409);await second.arrayBuffer()
      const anonymous=await fetch(address);assert.equal(anonymous.status,401);await anonymous.arrayBuffer()
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
  })
  await t.test('disable rejects session and leaves document unchanged',async()=>{
    await admin.query("UPDATE aitab_lite.members SET disabled=true WHERE id='a'")
    await assert.rejects(documents.write(a,'desktop',3,desktop),e=>e.status===401)
    await assert.rejects(documents.read(a,'desktop'),e=>e.status===401)
    assert.equal((await admin.query("SELECT revision FROM aitab_lite.documents WHERE owner_id='a'")).rows[0].revision,'3')
  })
})
