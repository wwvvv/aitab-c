import { resolve } from 'node:path'
import { createRuntime } from '../src/runtime.mjs'
import { loadNativeDelivery, loadInitialDesktop } from '../src/native.mjs'
import { startLocalServer } from '../src/local-server.mjs'

// Credentials must already be in the process environment. Never reads .env,
// creates accounts, migrates a DB or prints its URL/secret.
let runtime,server
try {
  if(process.argv.length!==6||process.argv[2]!=='--native-stage'||process.argv[4]!=='--defaults')throw Error('Arguments')
  if(process.env.DDLI_LITE_MODE!=='local')throw Error('Local mode required')
  const initialDesktop=await loadInitialDesktop(resolve(process.argv[5]))
  const nativeHandler=await loadNativeDelivery({directory:resolve(process.argv[3]),origin:process.env.DDLI_LITE_ORIGIN})
  runtime=await createRuntime({env:process.env,initialDesktop})
  const origin=new URL(runtime.config.origin)
  if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||!origin.port)throw Error('Loopback HTTP required')
  server=await startLocalServer({runtime,nativeHandler,port:Number(origin.port)})
  console.log('DDLI Lite local preview: '+server.url)
  let stopping
  const stop=()=>stopping||=(async()=>{await server.close();await runtime.close()})()
  process.once('SIGINT',()=>stop().catch(()=>{process.exitCode=1}))
  process.once('SIGTERM',()=>stop().catch(()=>{process.exitCode=1}))
}catch{
  if(server)await server.close()
  if(runtime)await runtime.close()
  console.error('Local startup rejected: check explicit configuration, schema and native stage')
  process.exitCode=1
}
