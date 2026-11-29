// Reproducible local web/PWA build from the imported, pinned LightRead source.
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const cwd=fileURLToPath(new URL('../source/apps/lightread/',import.meta.url));
const output=process.env.AITAB_LIGHTREAD_OUTPUT;
const env={...process.env,DDLI_LIGHTREAD:'1'};delete env.TAURI_ENV_PLATFORM;delete env.LIGHTREAD_UI;
for(const args of [['node_modules/vue-tsc/bin/vue-tsc.js','-b'],['node_modules/vite/bin/vite.js','build',...(output ? ['--outDir',path.resolve(output)] : [])]]){
 const result=spawnSync(process.execPath,args,{cwd,env,stdio:'inherit',timeout:300000});
 if(result.status!==0){process.exitCode=1;throw Error('LIGHTREAD_BUILD_FAILED');}
}
const upstream=JSON.parse(await readFile(new URL('../source/apps/lightread/UPSTREAM.json',import.meta.url),'utf8'));
const destination=output ? pathToFileURL(path.resolve(output)+path.sep) : new URL('../artifacts/lightread-web/',import.meta.url);
await writeFile(new URL('UPSTREAM.json',destination),JSON.stringify(upstream,null,2)+'\n');
await writeFile(new URL('LICENSE.txt',destination),await readFile(new URL('../source/apps/lightread/LICENSE',import.meta.url)));
console.log(JSON.stringify({built:true,version:upstream.ref,root,output:fileURLToPath(destination),originalUI:true,pwaScope:'/lightread/'}));
