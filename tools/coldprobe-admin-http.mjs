// Runs inside a fresh isolated web container, never the 18149 container.
// The caller supplies the disposable administrator's cookie on stdin.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

let step='input';
try{
 let raw='';for await(const part of process.stdin)raw+=part;
 const input=JSON.parse(raw),origin='http://127.0.0.1:18149';
 const admin={cookie:input.cookie,csrf:input.csrf};assert.ok(admin.cookie&&admin.csrf);
 const password=()=>randomBytes(24).toString('base64url');
 const initial={username:'coldreg_fixture',password:password()};
 const managed={username:'coldmanaged_fixture',password:password()};
 const extra={username:'coldclosed_fixture',password:password()};
 async function request(path,{method='GET',body,session,expected=200}={}){
  const r=await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{origin,'x-dtab-client':'newtab-v1',...(session?{cookie:session.cookie,'x-dtab-csrf':session.csrf}:{}),
    ...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  assert.equal(r.status,expected,`unexpected status for ${path}`);
  const json=await r.json();return {response:r,data:json.data};
 }
 async function login(account){
  const value=await request('/dtab/auth/login',{method:'POST',body:account});
  const cookie=value.response.headers.getSetCookie().find(x=>x.startsWith('ddlihistory2331_session='))?.split(';')[0];
  assert.ok(cookie&&value.data.csrfToken);return {cookie,csrf:value.data.csrfToken};
 }
 async function settings(){return (await request('/dtab/admin/settings',{session:admin})).data;}
 async function save(value){return (await request('/dtab/admin/settings',{method:'PUT',session:admin,body:value})).data;}
 async function desktop(session){return (await request('/dtab/desktop',{session})).data;}
 step='initial-state';
 const starting=await settings();assert.equal(starting.registration_open,false);assert.equal(starting.default_desktop,null);
 const existingBefore=await desktop(admin);assert.equal(existingBefore.initialized,true);
 const startingUsers=(await request('/dtab/admin/users',{session:admin})).data;assert.equal(startingUsers.length,1);
 step='closed-registration';
 await request('/dtab/auth/register',{method:'POST',body:extra,expected:403});
 assert.equal((await request('/dtab/admin/users',{session:admin})).data.length,1);
 step='template-a';
 const first=structuredClone(existingBefore.desktop);first.baseConfig.ddliDefaultProbe='isolated-A';
 await save({expectedRevision:Number(starting.revision),defaultDesktop:first,registrationOpen:true});
 assert.equal((await request('/dtab/auth/registration')).data.registrationOpen,true);
 const publicA=(await request('/catalog/desktop-template')).data;assert.equal(publicA.baseConfig.ddliDefaultProbe,'isolated-A');
 step='register-first-user';
 await request('/dtab/auth/register',{method:'POST',body:initial});
 const firstSession=await login(initial),firstDesktop=await desktop(firstSession);
 assert.equal(firstDesktop.revision,1);assert.deepEqual(firstDesktop.desktop,first);
 step='template-b';
 const second=structuredClone(first);second.baseConfig.ddliDefaultProbe='isolated-B';
 const savedA=await settings();await save({expectedRevision:Number(savedA.revision),defaultDesktop:second,registrationOpen:false});
 assert.equal((await request('/dtab/auth/registration')).data.registrationOpen,false);
 const publicB=(await request('/catalog/desktop-template')).data;assert.equal(publicB.baseConfig.ddliDefaultProbe,'isolated-B');
 assert.deepEqual(await desktop(firstSession),firstDesktop);
 assert.deepEqual(await desktop(admin),existingBefore);
 step='managed-second-user';
 await request('/dtab/admin/users',{method:'POST',session:admin,body:managed});
 const secondSession=await login(managed),secondDesktop=await desktop(secondSession);
 assert.equal(secondDesktop.revision,1);assert.deepEqual(secondDesktop.desktop,second);
 await request('/dtab/auth/register',{method:'POST',body:extra,expected:403});
 step='ordinary-user-denied';
 await request('/dtab/admin/settings',{method:'PUT',session:firstSession,
  body:{expectedRevision:Number((await settings()).revision),registrationOpen:true},expected:403});
 await request('/dtab/admin/users',{method:'POST',session:firstSession,body:extra,expected:403});
 const users=(await request('/dtab/admin/users',{session:admin})).data;
 assert.deepEqual(users.map(user=>user.username).sort(),['coldmanaged_fixture','coldprobe_fixture','coldreg_fixture']);
 assert.deepEqual(await desktop(firstSession),firstDesktop);assert.deepEqual(await desktop(secondSession),secondDesktop);
 step='invalid-template-guard';
 // validDesktop accepts object-valued unionConfig but the template reader does
 // not. Observe, rather than assume, whether the current image rejects it.
 const bad=structuredClone(second);bad.unionConfig={invalid:'not-an-array'};
 const current=await settings();
 const attempted=await fetch(origin+'/dtab/admin/settings',{method:'PUT',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{origin,'x-dtab-client':'newtab-v1','content-type':'application/json',cookie:admin.cookie,'x-dtab-csrf':admin.csrf},
  body:JSON.stringify({expectedRevision:Number(current.revision),defaultDesktop:bad})});
 const catalog=await fetch(origin+'/catalog/desktop-template',{redirect:'error',signal:AbortSignal.timeout(15000)});
 const malformedTemplateRejected=attempted.status===400,catalogAvailableAfterMalformed=catalog.status===200;
 process.stdout.write(JSON.stringify({passed:malformedTemplateRejected&&catalogAvailableAfterMalformed,
  closedRegistrationRejected:true,registrationCanOpenAndClose:true,registeredUserInheritedFirst:true,
  adminCreatedUserInheritedSecond:true,existingUsersUnchanged:true,ordinaryUserDenied:true,
  publicTemplateUpdated:true,malformedTemplateRejected,catalogAvailableAfterMalformed,
  malformedTemplateStatus:attempted.status,catalogStatusAfterMalformed:catalog.status,
  onlySyntheticAccountsAndDatabase:true,browserAcceptance:false}));
}catch{
 process.stderr.write('COLDPROBE_HTTP_FAILED:'+step+'\n');process.exitCode=1;
}
