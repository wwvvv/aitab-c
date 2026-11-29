import {readdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const {build}=createRequire(new URL('../source/workers/package.json',import.meta.url))('esbuild');

export async function slimDesktopEntry(root){
 const dir=path.join(root,'chunks');const files=await readdir(dir),icons=new Map();
 // Only pure Tabler SVG component factories with a single export. Dialogs and widget state stay separate.
 for(const f of files.filter(n=>/^Icon.*\.js$/.test(n))){const src=await readFile(path.join(dir,f),'utf8');if(src.includes('@tabler/icons-vue')&&/export\{\w+ as I\};\s*$/.test(src)&&!src.includes('import('))icons.set(f,f.split('-')[0])}
 const built=await build({stdin:{contents:[...icons].map(([f,name])=>`export {I as ${name}} from './${f}';`).join('\n'),resolveDir:dir},bundle:true,write:false,minify:true,format:'esm',treeShaking:true,external:['./tailwind-*','./vendor-*'],legalComments:'inline'});
 await writeFile(path.join(dir,'desktop-icons.js'),built.outputFiles[0].contents);
 for(const f of files.filter(n=>n.endsWith('.js'))){let original=await readFile(path.join(dir,f),'utf8');let text=original.replace(/import\{I as (\w+?)\}from"\.\/(Icon[\w-]+\.js)";/g,(all,local,name)=>icons.has(name)?`import{${icons.get(name)} as ${local}}from"./desktop-icons.js";`:all).replace(/import"\.\/(Icon[\w-]+\.js)";/g,(all,name)=>icons.has(name)?'':all);
  if(f==='exportJob-DF5JQHEC.js'){
   if(!text.includes('import{f as t}from"./index-COgGUC9N.js";')||!text.includes('const a=await t(e=>'))throw Error('EXPORT_JOB_SEAM_CHANGED');
   text=text.replace('import{f as t}from"./index-COgGUC9N.js";','').replace('const a=await t(e=>','const {f:render}=await import("./index-COgGUC9N.js");const a=await render(e=>');
  }
  // Vite's dependency array still describes the upstream graph. CSS is not
  // discoverable by native import; scripts are, including our new icon chunk.
  if(f==='preload-helper-Bj79fh9f.js')text=text.replace('o=t(n.map(t=>','o=t(n.filter(t=>t.endsWith(".css")).map(t=>');
  if(f==='exportStatus-B7T54K_G.js')text=text.replace('import"./index-COgGUC9N.js";','').replace('import"./vendor-ffmpeg-Dj02sDgP.js";','');
  if(text!==original)await writeFile(path.join(dir,f),text);
 }
 return {icons:icons.size};
}
