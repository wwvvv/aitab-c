// Mirrors icons named by the reviewed import snapshots into artifacts/itab-icons.
// Rerunning keeps finished entries. Rejected or failed icons simply stay external.
import {createHash} from 'node:crypto';
import {copyFile,mkdir,readFile,readdir,unlink,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {classifyIcon,mirrorableUrl,sourceUrl} from '../source/webos/ddli-lite/src/itab-icons.mjs';
import {iconUrl,weatherIconCodes} from '../source/webos/ddli-lite/src/weather.mjs';
const root=new URL('../',import.meta.url),out=new URL('artifacts/itab-icons/',root),files=new URL('files/',out);
const json=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const snapshot=async name=>json((await json(`artifacts/itab-2.3.31/${name}/current-snapshot.json`)).snapshot);
const hosted=value=>typeof value==='string'&&mirrorableUrl.test(value);
// Static addresses written into the original front end (never edited; served rewritten).
async function frontEndUrls(directory){
 const found=[];
 for(const entry of await readdir(directory,{withFileTypes:true,recursive:true})){
  if(!entry.isFile()||!/\.(?:js|mjs|css|html)$/.test(entry.name))continue;
  const text=await readFile(new URL(entry.name,pathToFileURL(entry.parentPath+'/')),'utf8');
  for(const match of text.matchAll(sourceUrl))found.push(match[0].replace(/^http:/,'https:'));
 }
 return found;
}
const websites=(await snapshot('website-import')).websites.map(item=>item.original.imgSrc||item.original.src);
const widgetSnapshot=await snapshot('widget-import');
const widgets=(widgetSnapshot.items||widgetSnapshot.widgets||widgetSnapshot.records||[]).map(item=>(item.original||item).src);
const defaults=[...(await readFile(new URL('source/webos/itab-probe/native-defaults.json',root),'utf8')).matchAll(sourceUrl)].map(match=>match[0].replace(/^http:/,'https:'));
const frontEnd=await frontEndUrls(fileURLToPath(new URL('source/vendor/itab-2.3.31/',root)));
if(!websites.length||!widgets.length||!defaults.length||!frontEnd.length)throw Error('Icon sources missing');
// The weather adapter names these icons in its responses.
const weatherIcons=weatherIconCodes.map(iconUrl);
const urls=[...new Set([...websites,...widgets,...defaults,...frontEnd,...weatherIcons].filter(hosted))];
await mkdir(files,{recursive:true});
const manifest=await readFile(new URL('manifest.json',out),'utf8').then(JSON.parse,error=>{if(error.code==='ENOENT')return {};throw error;});
const failed={};let next=0,bytes=0;
// One name per source URL, so a saved desktop can be mapped back to exactly that URL.
const nameFor=(url,kind)=>createHash('sha256').update(url).digest('hex').slice(0,32)+'.'+kind;
for(const [url,old] of Object.entries(manifest)){
 const name=nameFor(url,old.split('.').pop());
 if(name!==old){await copyFile(new URL(old,files),new URL(name,files));manifest[url]=name;}
}
async function mirror(url){
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error('HTTP_'+response.status);
 const body=Buffer.from(await response.arrayBuffer()),kind=classifyIcon(body);
 if(!kind)throw Error('ICON_REJECTED');
 const name=nameFor(url,kind);
 await writeFile(new URL(name,files),body);bytes+=body.length;manifest[url]=name;
}
await Promise.all(Array.from({length:4},async()=>{
 while(next<urls.length){
  const url=urls[next++];if(manifest[url])continue;
  try{await mirror(url);}catch(error){failed[url]=error.message;}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
}));
await writeFile(new URL('manifest.json',out),JSON.stringify(manifest,null,1)+'\n');
const used=new Set(Object.values(manifest));
for(const name of await readdir(files))if(!used.has(name))await unlink(new URL(name,files));
const report={finishedAt:new Date().toISOString(),sources:{websites:websites.length,widgets:widgets.length,defaults:defaults.length,frontEnd:frontEnd.length},urls:urls.length,mirrored:Object.keys(manifest).length,newBytes:bytes,failed};
await writeFile(new URL('artifacts/itab-2.3.31/icon-mirror-result.json',root),JSON.stringify(report,null,1)+'\n');
console.log(JSON.stringify({...report,failed:Object.keys(failed).length}));
