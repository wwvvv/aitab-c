import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
const selection={kind:'icon',templateVersion:'2',templateContentHash:'a'.repeat(64)};
const reply=(data,status=200)=>Response.json({code:status,data},{status});
function fixture(mode='ok') {
  const calls=[];let receipt,release;
  const gate=new Promise(resolve=>{release=resolve});
  const result=()=>({revision:mode==='superseded'?5:4,desktop:{navConfig:[],baseConfig:{},
    lastDesktopReset:mode==='wrong-receipt'?{...receipt,templateContentHash:'b'.repeat(64)}:receipt}});
  const client=createSessionClient({fetchImpl:async(path,options)=>{
    calls.push({path,...options});
    if(path==='/dtab/auth/login')return reply({authenticated:true,user:{userId:JSON.parse(options.body).username},csrfToken:'csrf'});
    if(path==='/dtab/desktop/reset') {
      receipt=JSON.parse(options.body);
      if(mode==='delayed401'){await gate;return reply({},401)}
      if(mode==='conflict')return reply({},409);
      if(mode==='lost'||mode==='unknown')throw Error('lost response');
      return reply(result());
    }
    if(options.method==='PUT')return reply({revision:5});
    return reply(receipt&&mode!=='unknown'?result():
      {revision:3,desktop:{navConfig:[],baseConfig:{}}});
  }});
  return {client,calls,release};
}
for(const mode of ['ok','lost'])test('desktop reset verifies receipt and never repeats POST: '+mode,async()=>{
  const {client,calls}=fixture(mode);
  await client.login('a','synthetic');await client.read('desktop');
  const result=await client.resetDesktop(selection,3);
  assert.equal(result.revision,4);
  const posts=calls.filter(c=>c.path==='/dtab/desktop/reset');assert.equal(posts.length,1);
  assert.equal(posts[0].headers['X-Dtab-CSRF'],'csrf');assert.equal(posts[0].credentials,'same-origin');
  assert.equal(JSON.parse(posts[0].body).expectedRevision,3);
  await client.write('desktop',{navConfig:[],baseConfig:{}});
  assert.equal(JSON.parse(calls.at(-1).body).expectedRevision,4);
});
for(const mode of ['unknown','conflict'])test('unconfirmed reset blocks later writes until a new read: '+mode,async()=>{
  const {client,calls}=fixture(mode);
  await client.login('a','synthetic');await client.read('desktop');
  await assert.rejects(client.resetDesktop(selection,3));
  await assert.rejects(client.write('desktop',{}),/Read document/);
  assert.equal(calls.filter(c=>c.path==='/dtab/desktop/reset').length,1);
  assert.equal(calls.filter(c=>c.path==='/dtab/desktop'&&c.method==='GET').length,mode==='unknown'?2:1);
});
test('preview drift rejects before network; old reset 401 cannot clear new account',async()=>{
  const {client,calls,release}=fixture('delayed401');
  await client.login('a','synthetic');await client.read('desktop');
  const before=calls.length;
  await assert.rejects(client.resetDesktop(selection,2),/changed since preview/);
  await assert.rejects(client.resetDesktop({...selection,kind:'all'},3),/Invalid reset/);
  assert.equal(calls.length,before);
  const pending=client.resetDesktop(selection,3);
  const failed=assert.rejects(pending,/Session changed/);
  await assert.rejects(client.write('desktop',{}),/reset in progress/);
  await assert.rejects(client.read('desktop'),/reset in progress/);
  await client.login('b','synthetic');release();await failed;
  assert.equal(client.user.userId,'b');
  assert.equal(calls.filter(c=>c.path==='/dtab/desktop/reset').length,1);
});

for(const mode of ['superseded','wrong-receipt'])test('reset rejects mismatching readback: '+mode,async()=>{
  const {client,calls}=fixture(mode);
  await client.login('a','synthetic');await client.read('desktop');
  await assert.rejects(client.resetDesktop(selection,3),/uncertain/);
  await assert.rejects(client.write('desktop',{}),/Read document/);
  assert.equal(calls.filter(c=>c.path==='/dtab/desktop/reset').length,1);
});
