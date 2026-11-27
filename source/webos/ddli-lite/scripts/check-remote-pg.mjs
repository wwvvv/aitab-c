import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {preflight} from './remote-pg-check.mjs'
export {preflight,publicAddress,validateRemoteConfig} from './remote-pg-check.mjs'
const fail=code=>{throw Object.assign(Error(code),{preflightCode:code})}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  if(![4,5].includes(process.argv.length)||process.argv[2]!=='--config'||process.argv.length===5&&process.argv[4]!=='--database-only')fail('EXPLICIT_CONFIG_FILE_REQUIRED')
  const env=JSON.parse(await readFile(path.resolve(process.argv[3]),'utf8'))
  const local={} // No implicit .env reads; use only the explicit --config file.  const result=await preflight(env,{local,databaseOnly:process.argv[4]==='--database-only'});console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=2
 }catch(e){console.log(JSON.stringify({passed:false,reason:e.preflightCode||'CONFIG_FILE_INVALID',writesPerformed:false,cloudDeployed:false}));process.exitCode=2}
}
