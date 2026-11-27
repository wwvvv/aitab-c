import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

// Explicit, dependency-free source allowlist for the isolated probe. Preserve the
// same relative layout as the application so the shared handler needs no rewrites.
const sources=[
 'scripts/cloud-api-probe.mjs',
 'src/https-proxy.mjs',
 'src/service-auth.mjs',
 'src/cloud-routes.mjs',
 'src/reader-contract.mjs',
 'src/app-center-stats-contract.mjs',
 'src/component-transport.mjs'
]
export async function assembleHttpsProbe({output}={}){
 if(typeof output!=='string'||!output.trim())throw Error('FRESH_OUTPUT_REQUIRED')
 const out=path.resolve(output)
 // Existing and partially prepared destinations are never reused or overwritten.
 await fs.mkdir(out,{recursive:false})
 for(const directory of ['cloud-functions','public','scripts','src'])await fs.mkdir(path.join(out,directory))
 for(const name of sources)await fs.copyFile(new URL('../'+name,import.meta.url),path.join(out,name))
 await fs.writeFile(path.join(out,'package.json'),JSON.stringify({
  name:'ddli-isolated-https-probe',private:true,type:'module',
  scripts:{build:'node -e "console.log(\'probe only\')"'}
 },null,2)+'\n',{flag:'wx'})
 await fs.writeFile(path.join(out,'public/index.html'),'<!doctype html><title>DDLI temporary diagnostic</title>Temporary diagnostic only.\n',{flag:'wx'})
 await fs.writeFile(path.join(out,'edgeone.json'),JSON.stringify({
  buildCommand:'npm run build',outputDirectory:'public',
  cloudFunctions:{maxDuration:30,regions:{mainland:['ap-shanghai']}}
 },null,2)+'\n',{flag:'wx'})
 await fs.writeFile(path.join(out,'cloud-functions/check.js'),
  "export {createApiProbe,onRequest} from '../scripts/cloud-api-probe.mjs'\n",{flag:'wx'})
 return {prepared:true,deployed:false,containsCredentials:false}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.argv.length!==3)throw Error('FRESH_OUTPUT_REQUIRED')
 console.log(JSON.stringify(await assembleHttpsProbe({output:process.argv[2]})))
}
