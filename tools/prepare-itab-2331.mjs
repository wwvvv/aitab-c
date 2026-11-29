// Local export only. No DB, credentials, Docker, network or deployment actions.
import {mkdir,readFile,writeFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildItab2331Assets,isItab2331PublicAsset} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {ITAB_2331_INVENTORY_SHA256} from '../source/webos/ddli-lite/src/itab-2331-inventory.mjs';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function prepareItab2331(name, {outputParent = path.join(root,'artifacts')} = {}) {
  if(typeof name!=='string'||!/^native-2331-[a-z0-9-]{1,60}$/.test(name))throw Error('INVALID_EXPORT_NAME');
  const directory=path.join(root,'source/vendor/itab-2.3.31');
  const inventory=JSON.parse(await readFile(path.join(root,'artifacts/itab-2.3.31/original-inventory.json'),'utf8'));
  // Verify and adapt the full original before creating any output directory.
  const assets=await buildItab2331Assets({directory,inventory});
  const parent=path.resolve(outputParent);
  if(await realpath(parent)!==parent)throw Error('INDIRECT_OUTPUT');
  const output=path.join(parent,name);
  await mkdir(output); // Existing output is never overwritten or removed.
  const files=[];
  for(const [route,value] of [...assets].sort(([a],[b])=>a.localeCompare(b,'en'))) {
    if(!isItab2331PublicAsset(route))continue;
    const bytes=Buffer.from(value),relative='public'+route;
    const target=path.join(output,relative);
    await mkdir(path.dirname(target),{recursive:true});
    await writeFile(target,bytes,{flag:'wx'});
    files.push({path:relative,bytes:bytes.length,sha256:sha(bytes)});
  }
  // '/' is newtab.html, not the original index.html: retain both without renaming originals.
  const manifest={schemaVersion:2,version:'2.3.31',originalFiles:inventory.files.length,
    originalInventorySHA256:ITAB_2331_INVENTORY_SHA256,entry:'public/newtab.html',
    rootRoute:'/newtab.html',staticFiles:files.length,files,
    localExportOnly:true,deploymentReady:false,browserVerified:false};
  // Catch original-package drift during export, not just at its start.
  const after=await buildItab2331Assets({directory,inventory});
  if(after.size!==assets.size)throw Error('INPUT_CHANGED_DURING_EXPORT');
  for(const [route,bytes] of assets){if(!after.has(route)||!Buffer.from(after.get(route)).equals(Buffer.from(bytes)))throw Error('INPUT_CHANGED_DURING_EXPORT');}
  for(const item of files){const bytes=await readFile(path.join(output,item.path));if(bytes.length!==item.bytes||sha(bytes)!==item.sha256)throw Error('EXPORT_CHANGED');}
  await writeFile(path.join(output,'native-delivery.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return {output,...manifest};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const result=await prepareItab2331(process.argv[2]);
  console.log(JSON.stringify({output:result.output,staticFiles:result.staticFiles,deploymentReady:false}));
}
