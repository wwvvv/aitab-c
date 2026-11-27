// Operator-only diagnostic. Not a Makers deployment transport.
import {readFile} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import net from 'node:net'
import pg from 'pg'
import {buildConfig} from '../src/config.mjs'

let tunnel, client
const result={passed:false,transport:'ssh-loopback',cloudReachabilityVerified:false,writesPerformed:false}
try {
  if(process.argv.length!==4 || process.argv[2]!=='--config') throw Error('EXPLICIT_CONFIG_REQUIRED')
  const env=JSON.parse(await readFile(process.argv[3],'utf8'))
  // This DB-only check does not validate the future site Origin.
  env.DDLI_LITE_ORIGIN='https://ssh-diagnostic.example.invalid'
  const {poolOptions}=buildConfig(env)
  if(poolOptions.database!=='ddli_lite_preview' || poolOptions.port!==15439 || poolOptions.user!=='ddli_runtime') throw Error('DEDICATED_TARGET_REQUIRED')
  const reservation=net.createServer()
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve)})
  const port=reservation.address().port
  await new Promise(resolve=>reservation.close(resolve))
  tunnel=spawn('ssh',['-N','-T','-o','BatchMode=yes','-o','ExitOnForwardFailure=yes','-o','ConnectTimeout=10','-o','ServerAliveInterval=10','-L',`127.0.0.1:${port}:127.0.0.1:15439`,'dalios-shanghai'],{windowsHide:true,stdio:'ignore'})
  let spawnFailed=false;tunnel.on('error',()=>{spawnFailed=true})
  let ready=false
  for(let n=0;n<60;n++){
    if(spawnFailed || tunnel.exitCode!==null)throw Error('SSH_FAILED')
    ready=await new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port});socket.setTimeout(200);socket.on('connect',()=>{socket.destroy();resolve(true)});socket.on('error',()=>resolve(false));socket.on('timeout',()=>{socket.destroy();resolve(false)})})
    if(ready)break
    await new Promise(resolve=>setTimeout(resolve,200))
  }
  if(!ready)throw Error('SSH_NOT_READY')
  // Preserve original certificate identity closure and CA; override TCP destination only.
  client=new pg.Client({...poolOptions,host:'127.0.0.1',port,application_name:'ddli-ssh-readonly-check'})
  await client.connect()
  await client.query('BEGIN READ ONLY')
  const {rows:[row]}=await client.query("SELECT current_setting('server_version_num')::int AS version, current_database() AS database, (SELECT version FROM aitab_lite.schema_version) AS schema, ssl, pg_stat_ssl.version AS tls FROM pg_stat_ssl WHERE pid=pg_backend_pid()")
  await client.query('ROLLBACK')
  result.passed=Math.floor(row.version/10000)===18&&row.schema===2&&row.ssl===true&&row.database==='ddli_lite_preview'
  Object.assign(result,{pgMajor:Math.floor(row.version/10000),schemaVersion:row.schema,tls:row.tls,certificateVerification:true})
} catch {result.reason='SSH_OR_PG_CHECK_FAILED'}
finally {
  if(client)await client.end().catch(()=>{})
  if(tunnel && tunnel.exitCode===null){const stopped=new Promise(resolve=>tunnel.once('close',resolve));tunnel.kill();await stopped}
}
console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2
