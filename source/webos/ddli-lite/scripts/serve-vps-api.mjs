import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import pg from 'pg'
import {createRuntime} from '../src/runtime.mjs'
import {loadInitialDesktop} from '../src/native.mjs'
import {startApiServer} from '../src/api-server.mjs'
import {buildApiDeploymentConfig} from '../src/deployment-config.mjs'
import {loadIconMirror} from '../src/itab-icons.mjs'
import {createBackupArchive} from '../src/admin-backups.mjs'

export async function startDeployment({env,defaults,Pool=pg.Pool,runtimeFactory=createRuntime,serverFactory=startApiServer,logger}){
 const deployment=buildApiDeploymentConfig(env)
 const icons=deployment.icons?await loadIconMirror(deployment.icons,deployment.config.origin):null
 const backups=deployment.backupDirectories?createBackupArchive(deployment.backupDirectories):null
 const initialDesktop=await loadInitialDesktop(defaults)
 const runtime=await runtimeFactory({env,Pool,initialDesktop,notesV2:true,historyRestore:true,backups,icons})
 try{
  const server=await serverFactory({runtime,key:deployment.key,apiOrigin:deployment.apiOrigin,port:deployment.port,probe:deployment.probe,logger})
  let closing
  return {port:server.port,close:()=>closing||=(async()=>{try{await server.close()}finally{await runtime.close()}})()}
 }catch(error){await runtime.close();throw error}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let service
 try{
  if(process.argv.length!==6||process.argv[2]!=='--config'||process.argv[4]!=='--defaults')throw Error('ARGUMENTS')
  const env=JSON.parse(await readFile(process.argv[3],'utf8'))
  service=await startDeployment({env,defaults:process.argv[5],logger:event=>console.log(JSON.stringify(event))})
  console.log(JSON.stringify({event:'DDLI_API_READY',host:'127.0.0.1',port:service.port,notesV2:true,historyRestore:true}))
  const stop=()=>service.close().catch(()=>{console.error('DDLI_API_SHUTDOWN_FAILED');process.exitCode=1})
  process.once('SIGTERM',stop);process.once('SIGINT',stop)
 }catch{
  if(service)await service.close().catch(()=>{})
  console.error('DDLI_API_STARTUP_FAILED');process.exitCode=1
 }
}
