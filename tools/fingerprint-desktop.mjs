import {createHash} from 'node:crypto';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

// Leaf modules only: hashing a module before rewriting its imports would produce a false fingerprint.
export async function fingerprintDesktop(root){
 const names=new Map();
 for(const dir of ['chunks','aitab-assets','webfont'])for(const name of await readdir(path.join(root,dir))){
  if(!(dir==='chunks'?/^vendor-[\w-]+\.js$/:dir==='webfont'?/\.woff2?$/:/^[a-f\d]{32}\.webp$/).test(name))continue;
  const bytes=await readFile(path.join(root,dir,name));if(dir==='chunks'&&/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](?:\.|\/)/.test(bytes.toString()))continue;
  const ext=path.extname(name),hashed='sha256-'+createHash('sha256').update(bytes).digest('hex')+ext;
  await writeFile(path.join(root,dir,hashed),bytes);names.set(name,hashed);
 }
 const pattern=new RegExp(`(?<![\\w.-])(?:${[...names.keys()].map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?![\\w.-])`,'g');
 async function rewrite(dir){for(const e of await readdir(dir,{withFileTypes:true})){
  const fp=path.join(dir,e.name);if(e.isDirectory()){if(!['creator','admin','__worker','aitab-assets'].includes(e.name))await rewrite(fp);continue}
  if(e.name.startsWith('sha256-')||! /\.(?:m?js|html|css|json)$/.test(e.name))continue;
  const text=await readFile(fp,'utf8'),next=text.replace(pattern,k=>names.get(k));if(next!==text)await writeFile(fp,next);
 }}await rewrite(root);return names.size;
}
