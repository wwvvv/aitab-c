import test from 'node:test';
import assert from 'node:assert/strict';
import {appCenterLoginKey,setAppCenterLoginKey} from '../src/browser/app-center-login.mjs';

const key='widget-0123456789abcdef01234567';

test('login return retains the detail without replacing unrelated URL or history state',()=>{
 const location={href:'https://example.test/app.html?component=appcenter#section'};
 const state={scroll:42};
 const history={state,replaceState(next,unused,href){assert.equal(next,state);location.href=href;}};
 setAppCenterLoginKey(key,{location,history});
 assert.equal(appCenterLoginKey(location.href),key);
 assert.equal(new URL(location.href).searchParams.get('component'),'appcenter');
 assert.equal(new URL(location.href).hash,'#section');
 setAppCenterLoginKey(null,{location,history});
 assert.equal(location.href,'https://example.test/app.html?component=appcenter#section');
 setAppCenterLoginKey('mine',{location,history});
 assert.equal(appCenterLoginKey(location.href),'mine');
 setAppCenterLoginKey(null,{location,history});
 assert.equal(appCenterLoginKey('https://example.test/?appCenterDetail=https://other.test'),null);
 assert.throws(()=>setAppCenterLoginKey('https://other.test',{location,history}),/无效应用/);
});

