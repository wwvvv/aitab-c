import {readdir,readFile,writeFile,mkdir,access} from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const revision='ddc2bdd14550afa1093d2787fb183a9610749f47';
const upstream=path.join(root,'artifacts/vben-import/vue-vben-admin-'+revision),target=path.join(root,'source/admin');
try{await access(target);throw Error('Destination exists; do not overwrite');}catch(e){if(e.code!=='ENOENT')throw e;}
const roots=['packages','internal','apps/web-antd'];const rootFiles=['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','.npmrc','LICENSE','turbo.json'];const records=[];
async function copy(relative){const bytes=await readFile(path.join(upstream,relative));let category='source/admin',name=relative;
 if(/\.md$/i.test(relative))category='docs/vendor/vben';
 if(path.basename(relative).startsWith('.env'))category='runtime/vben-upstream';
 if(/(?:^|\/)(dist|build|coverage|node_modules|\.git)(?:\/|$)/.test(relative))throw Error('Unexpected generated input: '+relative);
 const out=path.join(root,category,name);await mkdir(path.dirname(out),{recursive:true});await writeFile(out,bytes,{flag:'wx'});records.push({source:relative,target:path.relative(root,out).replaceAll('\\','/')});
}
async function walk(relative){for(const e of await readdir(path.join(upstream,relative),{withFileTypes:true})){if(e.isSymbolicLink())throw Error('Symlink not accepted');const name=relative+'/'+e.name;if(e.isDirectory())await walk(name);else await copy(name);}}
for(const name of rootFiles)await copy(name);for(const dir of roots)await walk(dir);
const pkgPath=path.join(target,'package.json'),pkg=JSON.parse(await readFile(pkgPath,'utf8'));
pkg.scripts={build:'pnpm --filter @vben/web-antd build',dev:'pnpm --filter @vben/web-antd dev',typecheck:'pnpm --filter @vben/web-antd typecheck'};
for(const name of ['@vben/turbo-run','@vben/vsh'])delete pkg.devDependencies[name];await writeFile(pkgPath,JSON.stringify(pkg,null,2)+'\n');
const ws=path.join(target,'pnpm-workspace.yaml');await writeFile(ws,(await readFile(ws,'utf8')).replace(/  - (scripts\/\*|docs|playground)\r?\n/g,''));
await writeFile(path.join(root,'artifacts/vben-import/import.json'),JSON.stringify({revision,records,sourceURL:'https://github.com/vbenjs/vue-vben-admin',adaptedRootScripts:true},null,2));console.log('Imported '+records.length+' classified files');
