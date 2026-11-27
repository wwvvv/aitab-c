// Local-only: never opens registration, uses existing accounts, or contacts cloud services.
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {checkLayout} from './s4d-layout-checks.mjs';

const origin='http://127.0.0.1:18287';
function sql(input){
  const result=spawnSync('docker',['exec','-i','aitab-v3-pg','psql','-U','postgres','-d','aitab_v3','-v','ON_ERROR_STOP=1','-q'],{input,encoding:'utf8'});
  if(result.status!==0)throw Error('本地验收夹具 SQL 未完成');
}
const members=[randomUUID(),randomUUID()],app='s4d.'+randomUUID(),tokens=members.map(()=>randomBytes(32).toString('base64url'));
async function client(token){
  const cookie='aitab_session='+token;
  const s=await fetch(origin+'/api/v1/auth/session',{headers:{Cookie:cookie},redirect:'error'});assert.equal(s.status,200);
  const {data:{csrfToken}}=await s.json();
  return (path,{method='GET',body,csrf=csrfToken}={})=>fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',Cookie:cookie,'Content-Type':'application/json',...(csrf?{'X-CSRF-Token':csrf}:{})},body:body===undefined?undefined:JSON.stringify(body)});
}
const list=members.map(id=>`'${id}'`).join(',');
sql('BEGIN;'+members.map((id,i)=>`INSERT INTO aitab_lite.members(id) VALUES('${id}'); INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES('${createHash('sha256').update(tokens[i]).digest('hex')}','${id}',now()+interval '5 minutes');`).join('')+`INSERT INTO aitab_lite.catalog_apps(app_id,name,kind,developer_id,status,visibility) VALUES('${app}','Local acceptance','app','${members[0]}','published','public'); COMMIT;`);
try{
  const [callA,callB]=await Promise.all(tokens.map(client));
  const lib='/api/v1/me/apps',appPath=lib+'/'+app;
  const writes=[[appPath,'POST',{}],[appPath+'/favorite','POST',{value:true}],[appPath+'/rating','POST',{rating:3}],[appPath+'/rating','DELETE',{}]];
  async function expect(path,options,status){const r=await callA(path,options);assert.equal(r.status,status,path);assert.equal(r.headers.get('cache-control'),'no-store',path);return r.json();}
  for(const [path,method,body] of writes)for(const csrf of [null,'invalid'])await expect(path,{method,body,csrf},403);
  assert.deepEqual((await expect(lib,{},200)).data.items,[]);
  await expect(appPath,{method:'POST',body:{}},200);
  await expect(appPath+'/favorite',{method:'POST',body:{value:true}},200);
  for(const rating of [1,5])assert.equal((await expect(appPath+'/rating',{method:'POST',body:{rating}},200)).data.rating,rating);
  for(const rating of [0,6,2.5,'3',null])assert.equal((await expect(appPath+'/rating',{method:'POST',body:{rating}},400)).error.code,'BAD_RATING');
  const [row]=(await expect(lib,{},200)).data.items;assert.equal(row.favorited,true);assert.equal(row.myRating,5);
  await expect(appPath+'/rating',{method:'DELETE',body:{}},200);
  console.log('PASS catalog: integer rating bounds and BAD_RATING; missing/incorrect CSRF; personal responses no-store');
  if(!process.argv.includes('--catalog-only'))await checkLayout({callA,callB});
}finally{
  sql(`BEGIN; DELETE FROM aitab_lite.audit_events WHERE actor_id IN (${list}); DELETE FROM aitab_lite.catalog_apps WHERE app_id='${app}'; DELETE FROM aitab_lite.documents WHERE owner_id IN (${list}); DELETE FROM aitab_lite.sessions WHERE member_id IN (${list}); DELETE FROM aitab_lite.members WHERE id IN (${list}); COMMIT;`);
}
