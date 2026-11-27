import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const archive=path.join(root,'artifacts/imgbed-upstream/v2.7.8.tar.gz');
const source=path.join(root,'source/apps/imgbed'),out=path.join(root,'artifacts/imgbed');
try{await lstat(source);throw Error('ImgBed source already exists; refusing to overwrite');}catch(e){if(e.code!=='ENOENT')throw e;}
function tar(args,binary=false){const r=spawnSync('tar',args,{encoding:binary?undefined:'utf8',maxBuffer:64*1024*1024});if(r.status!==0)throw Error(String(r.stderr));return r.stdout;}
const members=tar(['-tzf',archive]).trim().split(/\r?\n/),prefix='CloudFlare-ImgBed-2.7.8/';
if(members.some(name=>!name.startsWith(prefix)||name.split('/').includes('..')||name.includes('\\')))throw Error('Unsafe archive member');
const selected=members.filter(name=>!name.endsWith('/')&&/^(functions\/|database\/|LICENSE$)/.test(name.slice(prefix.length)));
const literal=name=>name.replaceAll('[','[[]').replaceAll('?','[?]').replaceAll('*','[*]');
await mkdir(source,{recursive:true});
tar(['-xzf',archive,'--strip-components','1','-C',source,...selected.map(literal)]);
await writeFile(path.join(source,'package.json'),JSON.stringify({name:'aitab-imgbed',version:'2.7.8',private:true,type:'module',dependencies:{'@aws-sdk/client-s3':'3.726.1','@cloudflare/pages-plugin-sentry':'1.1.3','@sentry/tracing':'7.114.0'}},null,2)+'\n',{flag:'wx'});
await mkdir(path.join(out,'public'),{recursive:true});
const assets=members.filter(name=>name.startsWith(prefix+'frontend-dist/')&&!name.endsWith('/')&&!/\.(map|gz)$/.test(name));
tar(['-xzf',archive,'--strip-components','2','-C',path.join(out,'public'),...assets.map(literal)]);
await mkdir(path.join(out,'worker'),{recursive:true});
const originalEntry=tar(['-xOf',archive,prefix+'deploy/worker/index.js']);
const cacheStart=originalEntry.indexOf('// ==================== Worker Cache ====================');
const workerStart=originalEntry.indexOf('// ==================== Worker 入口 ====================');
const cachedDispatch='return await maybeServeFromCache(request, ctx, () => executeChain(middlewares, handler, context));';
if(cacheStart<0||workerStart<=cacheStart||!originalEntry.includes(cachedDispatch))throw Error('Unexpected ImgBed adapter cache structure');
const entry=(originalEntry.slice(0,cacheStart)+originalEntry.slice(workerStart))
 .replace(cachedDispatch,'return await executeChain(middlewares, handler, context);')
 .replaceAll("'../../functions/","'../../../source/apps/imgbed/functions/");
await writeFile(path.join(out,'worker/index.js'),entry,{flag:'wx'});
await mkdir(path.join(root,'docs/upstream/imgbed'),{recursive:true});
for(const name of ['README.md','README_zh.md'])await writeFile(path.join(root,'docs/upstream/imgbed',name),tar(['-xOf',archive,prefix+name]),{flag:'wx'});
const archiveSha256=createHash('sha256').update(await readFile(archive)).digest('hex');
await writeFile(path.join(source,'UPSTREAM.json'),JSON.stringify({repository:'https://github.com/MarSeventh/CloudFlare-ImgBed',version:'v2.7.8',archive:'artifacts/imgbed-upstream/v2.7.8.tar.gz',archiveSha256,license:'MIT',sourceFiles:selected.length,assets:assets.length,documentation:'docs/upstream/imgbed',workerEntry:'artifacts/imgbed/worker/index.js',excluded:['server adapters','maintenance scripts','dependency directories','source maps','compressed duplicates','private files']},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({imported:true,version:'v2.7.8',archiveSha256,sourceFiles:selected.length,assets:assets.length}));
