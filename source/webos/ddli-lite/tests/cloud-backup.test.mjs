import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,readFile,readdir,access} from 'node:fs/promises'
import path from 'node:path'
import {backupDatabase,validateBackupConfig} from '../../../../tools/cloud-backup.mjs'
import {tempDirectory} from './temp-directory.mjs'
async function fixture(t){
 const root=await tempDirectory(t,'cloud-backup-test-')
 const config={host:'127.0.0.1',port:15439,database:'ddli_lite_preview',user:'ddli_runtime_preview',passfile:path.join(root,'fixture.pgpass'),caFile:path.join(root,'fixture.crt'),directory:path.join(root,'scheduled'),copyDirectory:path.join(root,'replica')}
 await writeFile(config.passfile,'fixture-only-not-an-account',{mode:0o600});await writeFile(config.caFile,'fixture-ca')
 return {root,config}
}
test('backup finalizes only inspected archives and checks replica checksum without command-line secrets',async t=>{
 const {config}=await fixture(t),calls=[]
 const run=async(binary,args,options)=>{
  calls.push({binary,args})
  assert.equal(options.env.PGSSLMODE,'verify-full');assert.equal(options.env.PGPASSFILE,config.passfile)
  assert.ok(!args.includes(config.passfile))
  if(args[0]==='--version')return {stdout:'pg_dump (PostgreSQL) 18.6'}
  if(args[0]==='--list')return {stdout:'TABLE DATA aitab_lite members'}
  await writeFile(args.at(-1),'synthetic archive bytes');return {stdout:''}
 }
 const result=await backupDatabase(config,{run})
 assert.equal(result.passed,true);assert.equal(result.replicaVerified,true);assert.equal(result.restorationVerified,false);assert.equal(result.deletedArchives,0)
 assert.equal(await readFile(path.join(config.directory,result.name),'utf8'),await readFile(path.join(config.copyDirectory,result.name),'utf8'))
 assert.match(await readFile(path.join(config.directory,'last-success'),'utf8'),/^\d+\n$/)
 assert.equal((await readdir(config.directory)).some(name=>name.endsWith('.part')),false)
 assert.equal(calls.filter(call=>call.args[0]!=='--version').length,2)
})
test('failed dump leaves an identifiable partial file and cannot create a success marker',async t=>{
 const {config}=await fixture(t)
 const run=async(_binary,args)=>{if(args[0]==='--version')return {stdout:'pg_dump (PostgreSQL) 18.6'};throw Error('fixture confidential error')}
 await assert.rejects(backupDatabase(config,{run}),error=>error.message==='BACKUP_FAILED'&&!error.message.includes('confidential'))
 await assert.rejects(access(path.join(config.directory,'last-success')))
 assert.equal((await readdir(config.directory)).filter(name=>name.endsWith('.dump')).length,0)
 assert.equal((await readdir(config.directory)).filter(name=>name.endsWith('.part')).length,1)
})
test('backup config requires an explicit local dedicated database and private file paths',()=>{
 const config={host:'127.0.0.1',port:15439,database:'ddli_lite_preview',user:'app_runtime',passfile:path.resolve('fixture.pgpass'),caFile:path.resolve('fixture.crt'),directory:path.resolve('archives')}
 assert.equal(validateBackupConfig(config).user,'app_runtime')
 assert.throws(()=>validateBackupConfig({host:'public.example.org'}))
 assert.throws(()=>validateBackupConfig({host:'127.0.0.1',port:5432,database:'postgres',user:'postgres'}))
})
