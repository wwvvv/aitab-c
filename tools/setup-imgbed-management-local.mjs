import {readFile,writeFile} from 'node:fs/promises';

const credentials=JSON.parse(await readFile(new URL('../runtime/imgbed-cloud/credentials.json',import.meta.url),'utf8'));
if(credentials.origin!=='https://cloud.aitab.de'||!credentials.apiToken||!/^[A-Za-z0-9_-]{43}$/.test(credentials.controlToken||''))throw Error('Deploy ImgBed management before connecting it');
const file=new URL('../runtime/workers/.dev.vars',import.meta.url),previous=await readFile(file,'utf8');
const values={IMGBED_ORIGIN:credentials.origin,IMGBED_API_TOKEN:credentials.apiToken,IMGBED_CONTROL_TOKEN:credentials.controlToken};
const additions=[];
for(const [key,value] of Object.entries(values)){
 const match=previous.match(new RegExp('^'+key+'=(.*)$','m'));
 if(match){let existing=match[1].trim();if(existing.startsWith('"'))existing=JSON.parse(existing);if(existing!==value)throw Error('Existing '+key+' differs; refusing to overwrite');}
 else additions.push(key+'='+JSON.stringify(value));
}
if(additions.length)await writeFile(file,previous.trimEnd()+'\n'+additions.join('\n')+'\n',{mode:0o600});
console.log(JSON.stringify({configured:true,origin:credentials.origin,existingKeysPreserved:true,restartRequired:additions.length>0}));
