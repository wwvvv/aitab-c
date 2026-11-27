import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';

const admin=new URL('../../../admin/apps/web-antd/src/',import.meta.url);
test('actual DDLI transport retains HTTP status for session recovery',async()=>{
  const source=stripTypeScriptTypes(await readFile(new URL('api/ddli.ts',admin),'utf8'));
  const run=new Function('fetch',source.replaceAll('export ','')+';return {session};');
  for(const status of [401,403,503]){
    const api=run(async()=>new Response(JSON.stringify({code:status,msg:'test failure'}),{status}));
    await assert.rejects(api.session(),error=>error.status===status);
  }
});

test('actual Vben guard recovers expired/revoked UI markers without logging out another session',async()=>{
  let source=stripTypeScriptTypes(await readFile(new URL('router/guard.ts',admin),'utf8'));
  source=source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*/gm,'')
    .replace(/export\s*\{\s*createRouterGuard\s*\};?/,'');
  const factory=new Function('env','const {LOGIN_PATH,preferences,useAccessStore,useUserStore,useAuthStore,resetAllStores,startProgress,stopProgress,accessRoutes,coreRouteNames,generateAccess}=env;'+source+';return createRouterGuard;');
  for(const status of [401,403,503,0]){
    let resets=0,generated=0;
    const access={accessToken:'stale-cookie-marker',isAccessChecked:false,setLoginExpired(){},setAccessMenus(){},setAccessRoutes(){},setIsAccessChecked(){}};
    const user={userInfo:null};const failure=Object.assign(new Error('test'),{status});
    const guards=[];
    const router={beforeEach(fn){guards.push(fn);},afterEach(){},resolve(path){return {path};}};
    factory({LOGIN_PATH:'/auth/login',preferences:{transition:{progress:false},app:{defaultHomePath:'/users'}},useAccessStore:()=>access,useUserStore:()=>user,useAuthStore:()=>({async fetchUserInfo(){if(status)throw failure;return {roles:['admin'],homePath:'/users'};}}),resetAllStores(){resets++;access.accessToken=null;user.userInfo=null;},startProgress(){},stopProgress(){},accessRoutes:[],coreRouteNames:['Login'],async generateAccess(){generated++;return {accessibleMenus:[],accessibleRoutes:[]};}})(router);
    const to={name:'Users',path:'/users',fullPath:'/users',meta:{}};
    if(status===503){await assert.rejects(guards[1](to,{query:{}}),error=>error===failure);assert.equal(resets,0);}
    else if(status){
      assert.deepEqual(await guards[1](to,{query:{}}),{path:'/auth/login',query:{redirect:'%2Fusers'},replace:true});
      assert.equal(resets,1);assert.equal(generated,0);
      assert.equal(await guards[1]({name:'Login',path:'/auth/login',meta:{}},{query:{}}),true);
    }else {assert.equal((await guards[1](to,{query:{}})).path,'/users');assert.equal(resets,0);assert.equal(generated,1);}
  }
});

