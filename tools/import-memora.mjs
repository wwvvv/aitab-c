import {mkdir,writeFile,readFile,lstat,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const revision='d85dfc5b6db939d7934bc321f3fc540d2bc8748a',repository='https://github.com/LiuShen-Fork/Memora';
const target=path.join(root,'source/apps/memora');
const resume=process.argv.includes('--resume');
try{await lstat(target);if(!resume)throw Error('Memora source directory already exists; refusing to overwrite');await lstat(path.join(target,'UPSTREAM.json'));throw Error('Completed source import cannot be resumed');}catch(error){if(error.code!=='ENOENT')throw error;}
const imports=path.join(root,'artifacts/imports/memora');await mkdir(imports,{recursive:true});const archive=path.join(imports,revision+'.tar.gz');
let bytes;
if(resume)bytes=await readFile(archive);else{const download=await fetch('https://codeload.github.com/LiuShen-Fork/Memora/tar.gz/'+revision,{signal:AbortSignal.timeout(120000)});if(!download.ok)throw Error('Memora archive download failed: '+download.status);bytes=Buffer.from(await download.arrayBuffer());await writeFile(archive,bytes);}
const sha256=createHash('sha256').update(bytes).digest('hex');
function tar(args){const r=spawnSync('tar',args,{encoding:'utf8',maxBuffer:8*1024*1024});if(r.status!==0)throw Error(r.stderr||'tar failed');return r.stdout;}
const members=tar(['-tzf',archive]).trim().split(/\r?\n/),prefix=members[0].split('/')[0]+'/';
if(!prefix.includes(revision)||members.some(name=>!name.startsWith(prefix)||name.split('/').some(part=>part==='..')||name.includes('\\')))throw Error('Unsafe archive member');
const isDoc=name=>/\.(?:md|mdx|rst)$/i.test(name)&&!/(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(name);
const selected=members.filter(name=>{const rel=name.slice(prefix.length);return !name.endsWith('/')&&/^(?:cmd\/|web\/|go\.(?:mod|sum)$|LICENSE$)/.test(rel)&&!/(?:^|\/)(?:node_modules|data|\.output|\.nuxt|\.git)(?:\/|$)/.test(rel)&&!/(?:^|\/)\.env(?:\.|$)/.test(rel)&&!/(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(rel)&&!isDoc(rel);});
const selectedSet=new Set(selected);for(const line of tar(['-tvzf',archive]).split(/\r?\n/)){if(line.startsWith('l')&&[...selectedSet].some(name=>line.includes(name)))throw Error('Source archive contains selected symbolic links');}
const literal=name=>name.replaceAll('[','[[]').replaceAll('?','[?]').replaceAll('*','[*]');
await mkdir(target,{recursive:true});const missing=[];for(const member of selected){try{await lstat(path.join(target,member.slice(prefix.length)));}catch(error){if(error.code!=='ENOENT')throw error;missing.push(member);}}
if(missing.length)tar(['-xzf',archive,'--strip-components','1','-C',target,...missing.map(literal)]);
const docs=path.join(root,'docs/upstream/memora');await mkdir(docs,{recursive:true});const documentMembers=members.filter(name=>isDoc(name.slice(prefix.length)));
for(const member of documentMembers){const rel=member.slice(prefix.length),source=path.join(target,rel),destination=path.join(docs,rel);try{await lstat(source);await mkdir(path.dirname(destination),{recursive:true});await rename(source,destination);}catch(error){if(error.code!=='ENOENT')throw error;}}
if(documentMembers.length)tar(['-xzf',archive,'--strip-components','1','-C',docs,...documentMembers.map(literal)]);
await writeFile(path.join(target,'UPSTREAM.json'),JSON.stringify({repository,revision,license:'MIT',archiveSha256:sha256,archive:'artifacts/imports/memora/'+revision+'.tar.gz',sourceFiles:selected.length,documentation:'docs/upstream/memora',excluded:['deployment files','private configurations','generated outputs','dependency directories','unrelated agent context files']},null,2)+'\n');
console.log(JSON.stringify({imported:true,revision,sha256,sourceFiles:selected.length,source:'source/apps/memora'}));
