// Only completed dumps and bounded status markers are exposed. Deletion requires
// explicit opt-in and a writable mount; never execute backups or restore data.
import {constants} from 'node:fs';
import {lstat,open,readdir,readFile,realpath,unlink} from 'node:fs/promises';
import path from 'node:path';
import {Readable} from 'node:stream';

const fail=status=>Object.assign(Error('Backup archive unavailable'),{status});
const filename=name=>typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.dump$/.test(name);
const sources=['scheduled','manual'];
const runStages=new Set(['target','prepare','dump','archive-check','checksum','publish','success-marker','complete']);
const noRun=status=>({status,at:null,stage:null,exitCode:null});

export function createBackupArchive(directories,{allowDelete=false}={}){
 async function directory(source){
  if(!sources.includes(source)||!directories[source])throw fail(404);
  const dir=path.resolve(directories[source]),info=await lstat(dir);
  if(!info.isDirectory()||info.isSymbolicLink())throw fail(503);
  return realpath(dir);
 }
 async function success(dir){
  try{
   const file=path.join(dir,'last-success'),info=await lstat(file);
   if(!info.isFile()||info.isSymbolicLink()||info.size>64)throw Error();
   const value=(await readFile(file,'utf8')).trim(),milliseconds=Number(value)*1000;
   if(!/^\d+$/.test(value)||!Number.isSafeInteger(milliseconds)||milliseconds<=0||!Number.isFinite(new Date(milliseconds).getTime()))throw Error();
   return {status:'recorded',at:new Date(milliseconds).toISOString()};
  }catch(error){return {status:error.code==='ENOENT'?'missing':'unavailable',at:null};}
 }
 async function lastRun(dir){
  let handle;
  try{
   const file=path.join(dir,'last-run.json'),info=await lstat(file);
   if(!info.isFile()||info.isSymbolicLink()||info.size>512)throw Error();
   handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
   if(!(await handle.stat()).isFile())throw Error();
   const buffer=Buffer.alloc(513),{bytesRead}=await handle.read(buffer,0,buffer.length,0);
   if(bytesRead>512)throw Error();
   const value=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));
   if(!value||Array.isArray(value)||Object.keys(value).sort().join(',')!=='at,exitCode,stage,status'||
      !['success','failed'].includes(value.status)||!runStages.has(value.stage)||
      !Number.isInteger(value.exitCode)||value.exitCode<0||value.exitCode>255||
      (value.status==='success')!==(value.exitCode===0)||
      (value.status==='success'&&value.stage!=='complete')||
      typeof value.at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value.at))throw Error();
   const at=new Date(value.at).toISOString();
   if(at.replace('.000Z','Z')!==value.at)throw Error();
   return {status:value.status,at,stage:value.stage,exitCode:value.exitCode};
  }catch(error){return noRun(error.code==='ENOENT'?'missing':'unavailable');}
  finally{if(handle)await handle.close();}
 }
 return {
  readOnly:!allowDelete,
  async list(){
   const items=[],states={};let scheduledLastSuccess={status:'unavailable',at:null},scheduledLastRun=noRun('unavailable');
   for(const source of sources){
    try{
     const dir=await directory(source),entries=await readdir(dir,{withFileTypes:true});
     for(const entry of entries){
      if(!entry.isFile()||!filename(entry.name))continue;
      const info=await lstat(path.join(dir,entry.name));
      if(info.isFile()&&!info.isSymbolicLink())items.push({source,name:entry.name,size:info.size,modifiedAt:info.mtime.toISOString()});
     }
     states[source]={available:true};
     if(source==='scheduled'){scheduledLastSuccess=await success(dir);scheduledLastRun=await lastRun(dir);}
    }catch{states[source]={available:false};}
   }
   items.sort((a,b)=>b.modifiedAt.localeCompare(a.modifiedAt)||a.source.localeCompare(b.source)||a.name.localeCompare(b.name));
   return {items,sources:states,scheduledLastSuccess,scheduledLastRun};
  },
  async download(source,name){
   if(!sources.includes(source)||!filename(name))throw fail(404);
   let handle;
   try{
    const dir=await directory(source),file=path.join(dir,name),info=await lstat(file);
    if(!info.isFile()||info.isSymbolicLink()||path.dirname(await realpath(file))!==dir)throw fail(404);
    handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    const actual=await handle.stat();if(!actual.isFile())throw fail(404);
    const stream=Readable.toWeb(handle.createReadStream());handle=null;
    return new Response(stream,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(actual.size),'Content-Disposition':`attachment; filename="${name}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }catch(error){
    if(handle)await handle.close();
    if(error.status)throw error;
    throw fail(['ENOENT','ENOTDIR','ELOOP'].includes(error.code)?404:503);
   }
  },
  async remove(source,name){
   if(!allowDelete)throw fail(403);
   if(!sources.includes(source)||!filename(name))throw fail(404);
   try{
    const dir=await directory(source),file=path.join(dir,name),info=await lstat(file);
    if(!info.isFile()||info.isSymbolicLink()||path.dirname(await realpath(file))!==dir)throw fail(404);
    await unlink(file);
    return {source,name};
   }catch(error){
    if(error.status)throw error;
    throw fail(['ENOENT','ENOTDIR','ELOOP'].includes(error.code)?404:503);
   }
  },
 };
}
