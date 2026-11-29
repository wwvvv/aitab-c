import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile,unlink} from 'node:fs/promises';
import path from 'node:path';

// Only deduplicate same-directory generated ESM files. Relative imports then resolve identically.
export async function dedupeDesktopChunks(root){
 const dir=path.join(root,'chunks'),byHash=new Map(),aliases=new Map();let saved=0;
 for(const name of (await readdir(dir)).sort()){
  if(!/^index-[\w-]+\.js$/.test(name))continue;
  const data=await readFile(path.join(dir,name));const hash=createHash('sha256').update(data).digest('hex');
  if(byHash.has(hash)){aliases.set(name,byHash.get(hash));saved+=data.length}else byHash.set(hash,name);
 }
 if(!aliases.size)return {removed:0,saved};
 const pattern=new RegExp(`(?<=/|["'\x60])(?:${[...aliases.keys()].map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?=[?#"'\x60\\s]|$)`,'g');
 async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);if(entry.isDirectory()){if(!['aitab-assets','creator','__worker'].includes(entry.name))await walk(file);continue}
  if(!/\.(?:m?js|css|html|json)$/.test(entry.name))continue;
  const text=await readFile(file,'utf8'),next=text.replace(pattern,name=>aliases.get(name));if(next!==text)await writeFile(file,next);
 }}
 await walk(root);for(const name of aliases.keys())await unlink(path.join(dir,name));return {removed:aliases.size,saved};
}
