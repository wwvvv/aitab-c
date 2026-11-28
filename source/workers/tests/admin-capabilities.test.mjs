import test from 'node:test';
import assert from 'node:assert/strict';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {createAdminApi} from '../src/pg/admin-router.mjs';

const origin='https://open.aitab.de';
const env={ACCESS_TEAM_DOMAIN:'aitab.cloudflareaccess.com',ACCESS_AUD_TAG:'aud',APP_ORIGIN:origin,CORS_ADMIN_ORIGINS:[origin]};
const secret='admin-capability-test-secret-'.repeat(2);
const actor={id:'admin-1',email:'admin@aitab.de',roles:['platform_admin']};
const token=csrfFor('subject-1',secret);

function makeApi({deny=false}={}) {
  const calls=[];
  const handler=createAdminApi({env,csrfSecret:secret,
    verifyAccess:async()=>({sub:'subject-1',email:actor.email}),
    resolveAccessActor:async()=>actor,
    authorizeOperation:async(_env,input)=>{calls.push(input);if(deny)throw Object.assign(new Error('拒绝'),{status:403,code:'ACCESS_DENIED'});},
    runtimeCapabilities:{
      getAppCapabilities:async(_env,input)=>({appId:input.appId,capabilities:{cloud_storage:false,ai_text:false}}),
      setAppCapabilities:async(_env,input)=>({appId:input.appId,capabilities:input.capabilities,actorId:input.actor.id,requestId:input.requestId}),
    },
  });
  return {handler,calls};
}
function request(method,path,{body,csrf=token}={}) {
  const headers=new Headers({Origin:origin,'Cf-Access-Jwt-Assertion':'valid-access'});
  if(csrf)headers.set('X-CSRF-Token',csrf);
  if(body!==undefined)headers.set('Content-Type','application/json');
  return new Request(origin+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
}

test('capability GET/PUT use platform-admin RBAC, CSRF, and app-scoped data only',async()=>{
  const {handler,calls}=makeApi();
  const path='/open/api/v1/apps/app-one/capabilities';
  const read=await handler(request('GET',path));
  assert.equal(read.status,200);
  assert.deepEqual((await read.json()).data.capabilities,{cloud_storage:false,ai_text:false});
  const write=await handler(request('PUT',path,{body:{cloud_storage:true,ai_text:false}}));
  const result=await write.json();
  assert.equal(write.status,200);
  assert.deepEqual(result.data.capabilities,{cloud_storage:true,ai_text:false});
  assert.equal(result.data.actorId,'admin-1');
  assert.deepEqual(calls.map(x=>x.operation),['admin.app.capabilities','admin.app.capabilities']);

  const noCsrf=await handler(request('PUT',path,{body:{cloud_storage:true,ai_text:false},csrf:null}));
  assert.equal(noCsrf.status,403);
  assert.equal(calls.length,2);
});

test('capability endpoints honor RBAC denial before touching the service',async()=>{
  const {handler,calls}=makeApi({deny:true});
  const response=await handler(request('GET','/open/api/v1/apps/app-one/capabilities'));
  assert.equal(response.status,403);
  assert.equal(calls[0].operation,'admin.app.capabilities');
});
