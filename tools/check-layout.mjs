import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const allowed=new Set(['source','docs','tools','runtime','artifacts','README.md','AGENTS.md','.gitignore','.git']);
const issues=[];
for(const name of fs.readdirSync(root)) if(!allowed.has(name)) issues.push(name+': unexpected root entry');
function scan(dir){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  const p=path.join(dir,entry.name), rel=path.relative(root,p).replaceAll('\\','/');
  if(entry.isSymbolicLink()){issues.push(rel+': link requires review');continue;}
  if(entry.isDirectory()){
   if(['node_modules','.git'].includes(entry.name)) continue;
   if(['dist','build','coverage','.artifacts','.local'].includes(entry.name)) issues.push(rel+': generated directory belongs in artifacts');
   else scan(p);
  } else if(rel==='source/webos/ddli-lite/tests/fixtures/ipv6-cert.pem' && /^-----BEGIN CERTIFICATE-----/.test(fs.readFileSync(p,'utf8')) && !fs.readFileSync(p,'utf8').includes('PRIVATE KEY')) continue;
  else if(/\.(log|tap|dump|bak|pfx|key|pem)$/i.test(entry.name)||(/^\.env/.test(entry.name)&&entry.name!=='.env.example')) issues.push(rel+': private or generated file in tracked area');
 }
}
for(const name of ['source','docs','tools']) scan(path.join(root,name));
console.log(JSON.stringify({passed:issues.length===0,issues},null,2));
if(issues.length) process.exitCode=1;

