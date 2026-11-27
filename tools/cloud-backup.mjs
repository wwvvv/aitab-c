import {readFile,writeFile,mkdir,stat,rename,copyFile,open} from 'node:fs/promises'
import {constants} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const execute=promisify(execFile)
const fail=code=>{throw Object.assign(Error(code),{code})}
const absolute=value=>typeof value==='string'&&path.isAbsolute(value)&&value!==path.parse(value).root&&!/[\u0000-\u001f\u007f]/.test(value)
export function validateBackupConfig(config){
 const keys=['host','port','database','user','passfile','caFile','directory','copyDirectory','pgDump','pgRestore']
 if(!config||typeof config!=='object'||Array.isArray(config)||Object.keys(config).some(key=>!keys.includes(key)))fail('BACKUP_CONFIG_INVALID')
 if(!['127.0.0.1','::1','localhost'].includes(config.host)||!Number.isInteger(config.port)||config.port<1||config.port>65535||!/^ddli_lite_[a-z0-9_]{1,48}$/.test(config.database||'')||!/^[_a-z][_a-z0-9]{0,62}$/.test(config.user||'')||['postgres','root'].includes(config.user))fail('BACKUP_DATABASE_INVALID')
 if(!['passfile','caFile','directory'].every(key=>absolute(config[key]))||config.copyDirectory!==undefined&&(!absolute(config.copyDirectory)||path.resolve(config.copyDirectory)===path.resolve(config.directory)))fail('BACKUP_PATH_INVALID')
 for(const key of ['pgDump','pgRestore'])if(config[key]!==undefined&&!absolute(config[key]))fail('BACKUP_PROGRAM_INVALID')
 return Object.freeze({...config,pgDump:config.pgDump||'pg_dump',pgRestore:config.pgRestore||'pg_restore'})
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
export async function backupDatabase(input,{run=execute,now=()=>new Date()}={}){
 const config=validateBackupConfig(input)
 for(const key of ['passfile','caFile'])if(!(await stat(config[key])).isFile())fail('BACKUP_FILE_INVALID')
 if(process.platform!=='win32'&&((await stat(config.passfile)).mode&0o077))fail('BACKUP_PASSFILE_PERMISSIONS')
 await mkdir(config.directory,{recursive:true,mode:0o700})
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^PG/i.test(key)))
 Object.assign(env,{PGHOST:config.host,PGPORT:String(config.port),PGDATABASE:config.database,PGUSER:config.user,PGPASSFILE:config.passfile,PGSSLMODE:'verify-full',PGSSLROOTCERT:config.caFile,PGCONNECT_TIMEOUT:'10',PGOPTIONS:'-c default_transaction_read_only=on'})
 for(const binary of [config.pgDump,config.pgRestore]){
  const result=await run(binary,['--version'],{env,encoding:'utf8',timeout:10000,maxBuffer:65536})
  if(!/\(PostgreSQL\) 18\./.test(result.stdout))fail('BACKUP_PG18_TOOLS_REQUIRED')
 }
 const stamp=now().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')
 const name='scheduled-'+stamp+'-'+randomBytes(4).toString('hex')+'.dump'
 const final=path.join(config.directory,name),part=final+'.part'
 const fd=await open(part,'wx',0o600);await fd.close()
 try{
  await run(config.pgDump,['--format=custom','--no-owner','--no-acl','--schema=aitab_lite','--file',part],{env,encoding:'utf8',timeout:180000,maxBuffer:262144})
  const inspected=await run(config.pgRestore,['--list',part],{env,encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024})
  if(!inspected.stdout.includes('aitab_lite'))fail('BACKUP_ARCHIVE_INVALID')
  const bytes=await readFile(part);if(!bytes.length)fail('BACKUP_ARCHIVE_INVALID')
  const digest=sha(bytes)
  await writeFile(final+'.sha256',digest+'  '+name+'\n',{flag:'wx',mode:0o600})
  await rename(part,final)
  let replicaVerified=false
  if(config.copyDirectory){
   await mkdir(config.copyDirectory,{recursive:true,mode:0o700})
   const copy=path.join(config.copyDirectory,name)
   await copyFile(final,copy,constants.COPYFILE_EXCL)
   if(sha(await readFile(copy))!==digest)fail('BACKUP_REPLICA_MISMATCH')
   await writeFile(copy+'.sha256',digest+'  '+name+'\n',{flag:'wx',mode:0o600})
   replicaVerified=true
  }
  const success=path.join(config.directory,'last-success'),marker=success+'.'+randomBytes(4).toString('hex')+'.part'
  await writeFile(marker,String(Math.floor(now().getTime()/1000))+'\n',{flag:'wx',mode:0o600});await rename(marker,success)
  return {passed:true,name,bytes:bytes.length,sha256:digest,replicaVerified,restorationVerified:false,deletedArchives:0}
 }catch(error){throw Object.assign(Error('BACKUP_FAILED'),{code:error.code?.startsWith('BACKUP_')?error.code:'BACKUP_FAILED'})}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length!==4||process.argv[2]!=='--config')fail('BACKUP_CONFIG_FILE_REQUIRED')
  console.log(JSON.stringify(await backupDatabase(JSON.parse(await readFile(process.argv[3],'utf8')))))
 }catch(error){console.error(JSON.stringify({passed:false,reason:error.code?.startsWith('BACKUP_')?error.code:'BACKUP_FAILED'}));process.exitCode=1}
}
