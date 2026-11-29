import assert from 'node:assert/strict';
import test from 'node:test';
import open from '../src/open.mjs';
import worker from '../src/index.mjs';

const origin='http://127.0.0.1:19444';
const env={CORS_ADMIN_ORIGINS:[origin],CSRF_SECRET:'x'.repeat(40),ACCESS_AUD_TAG:'local',ACCESS_TEAM_DOMAIN:'localhost',ASSETS:{fetch(){assert.fail('creator reached protected assets');}}};
for(const [method,path] of [
  ['GET','/dashboard/'],['GET','/dashboard/assets/main.js'],['GET','/open/api/v1/roles'],
  ['GET','/'],['GET','/open/reviews'],['GET','/assets/app.js'],['GET','/open/api/v1/session'],
  ['GET','/open/api/v1/reviews'],['GET','/open/api/v1/releases/one'],['GET','/open/api/v1/publications'],
  ['POST','/open/api/v1/releases/one/preview'],['POST','/open/api/v1/reviews/one/claim'],
  ['POST','/open/api/v1/releases/one/decision'],['POST','/open/api/v1/releases/one/publish'],
  ['POST','/open/api/v1/apps/one/rollback'],
]) {
  // This synthetic cookie exercises the Access gate. A real desktop session is covered by tools/test-local-creator-isolation.mjs.
  test(`user session alone cannot ${method} ${path}`, async()=>{
    const res=await open.fetch(new Request(origin+path,{method,headers:{Cookie:'aitab_session=creator-only',Origin:origin}}),env);
    assert.equal(res.status,403);assert.ok(res.headers.get('cache-control').includes('no-store'));assert.equal(res.headers.get('set-cookie'),null);
  });
}

test('management routes reach the Access gate only on the production open origin',async()=>{
  const settings={...env,CORS_ADMIN_ORIGINS:['https://open.aitab.de'],APP_ORIGIN:'https://web.aitab.de',APP_RUNTIME_DOMAIN:'https://app.aitab.de'};
  for(const path of ['/dashboard/','/open/api/v1/session']){
    for(const host of ['web.aitab.de','app.aitab.de','open.aitab.de']){
      const response=await worker.fetch(new Request(`https://${host}${path}`),settings,{});
      assert.equal(response.status,host==='open.aitab.de'?403:404);
    }
  }
});
