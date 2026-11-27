import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
const reply=(data,status=200)=>Response.json({code:status,data},{status});
const identity=id=>({authenticated:true,user:{userId:id},csrfToken:'csrf-'+id});
test('component transport keeps FormData boundary, same-origin cookie and CSRF; no payment or upstream routes',async()=>{
  const calls=[];
  const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,...options});return reply(path==='/dtab/auth/login'?identity('a'):{operations:[]});}});
  await assert.rejects(client.component('/status'),e=>e.status===401);
  assert.equal(calls.length,0);
  await client.login('a','test');
  const form=new FormData();form.append('file',new Blob(['test']),'test.pdf');
  await client.component('/pdf/splitPdf',{method:'POST',body:form});
  assert.equal(calls.at(-1).body,form);assert.equal(calls.at(-1).headers['Content-Type'],undefined);
  assert.equal(calls.at(-1).headers['X-Dtab-CSRF'],'csrf-a');
  assert.equal(calls.at(-1).credentials,'same-origin');assert.equal(calls.at(-1).redirect,'error');
  assert.equal(calls.at(-1).headers.authorization,undefined);
  await client.component('/pdf/getCovertStatus',{params:{taskId:'id & ?'}});
  assert.equal(calls.at(-1).path,'/dtab/components/pdf/getCovertStatus?taskId=id+%26+%3F');
  await client.component('/records/getPage',{method:'POST',body:{pageNum:1}});
  assert.equal(calls.at(-1).body,'{"pageNum":1}');
  const before=calls.length;
  for(const p of ['/pay','/subscribe','https://api.itab.link/status','/../auth/login','/status?x=1'])await assert.rejects(client.component(p),/Unknown component/);
  await assert.rejects(client.component('/status',{method:'POST'}),/Unknown component/);
  assert.equal(calls.length,before);
});
test('late component response cannot leak old data or invalidate the newly logged-in account',async()=>{
  let resolve;
  const client=createSessionClient({fetchImpl:async(path,options)=>{
    if(path==='/dtab/auth/login')return reply(identity(JSON.parse(options.body).username));
    return new Promise(r=>resolve=r);
  }});
  await client.login('a','test');
  const pending=client.component('/status');
  const rejected=assert.rejects(pending,/Session changed/);
  await client.login('b','test');resolve(reply({},401));await rejected;
  assert.equal(client.user.userId,'b');
});
test('component expiry invalidates current account and rejects subsequent uploads',async()=>{
  const client=createSessionClient({fetchImpl:async(path)=>path==='/dtab/auth/login'?reply(identity('a')):reply({},401)});
  await client.login('a','test');await assert.rejects(client.component('/status'),e=>e.status===401);
  assert.equal(client.user,null);
  await assert.rejects(client.component('/uploadFile',{method:'POST',body:new FormData()}),e=>e.status===401);
});
test('native component bridge rejects an in-flight result when logout starts',async()=>{
  let release,started;
  const ready=new Promise(r=>started=r),user={userId:'a'};
  const client={user,refresh:async()=>user,component:()=>{started();return new Promise(r=>release=r);},logout:async()=>{}};
  const bridge=createNativeBridge({client});
  const pending=bridge.component('/status');const rejected=assert.rejects(pending,/账号正在切换/);
  await ready;
  const logout=bridge.logout();
  await assert.rejects(bridge.component('/status'),/账号正在切换/);
  release({code:200,data:{}});await rejected;await logout;
});
