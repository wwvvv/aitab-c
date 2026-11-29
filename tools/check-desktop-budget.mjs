import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {gzipSync} from 'node:zlib';

// Measure the observed startup set and follow any new static imports from it.
// Run before release fingerprinting so that a new hash cannot hide an entry.
export async function desktopBudget(root, limits){
 const seen=new Set(), sizes=new Map();
 async function bytes(name){if(!sizes.has(name)){const text=await readFile(path.join(root,name),'utf8');sizes.set(name,{text,gzip:gzipSync(text,{level:6}).length})}return sizes.get(name)}
 async function visit(name){
  if(seen.has(name))return;seen.add(name);
  const {text}=await bytes(name);
  for(const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*)["']((?:\.{1,2}\/|\/)[^"']+?\.m?js)["']/g))await visit(path.posix.resolve('/',path.posix.dirname(name),m[1]).slice(1));
 }
 const html=await readFile(path.join(root,'newtab.html'),'utf8');
 for(const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']\/([^"']+\.m?js)["']/g))await visit(match[1]);
 for(const name of limits.startup)await visit(name);
 let startup=0;for(const name of seen)startup+=sizes.get(name).gzip;
 let max=0,largest='';for(const entry of await readdir(path.join(root,'chunks'))){if(!/\.m?js$/.test(entry))continue;const {gzip}=await bytes('chunks/'+entry);if(gzip>max){max=gzip;largest=entry}}
 if(startup>limits.startupBytes||max>limits.chunkBytes)throw Error(`DESKTOP_BUDGET_EXCEEDED: startup ${startup}/${limits.startupBytes}; ${largest} ${max}/${limits.chunkBytes}`);
 return {startup,max,largest,modules:seen.size};
}
