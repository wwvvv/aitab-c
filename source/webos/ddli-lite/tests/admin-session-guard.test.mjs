import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../../workers/src/index.mjs';

const origin='https://open.aitab.de';
const settings={APP_ORIGIN:'https://web.aitab.de',APP_RUNTIME_DOMAIN:'https://app.aitab.de',CORS_ADMIN_ORIGINS:[origin],CSRF_SECRET:'s'.repeat(40)};

test('dashboard HTML and lazy chunks both require a verified management identity',async()=>{
  for(const path of ['/dashboard/','/dashboard/assets/review.js']){
    const result=await worker.fetch(new Request(origin+path,{headers:{Cookie:'aitab_session=desktop'}}),settings,{});
    assert.equal(result.status,403);
    assert.equal(result.headers.get('Cache-Control'),'no-store');
  }
});

test('management root points at dashboard while the public desktop has no dashboard alias',async()=>{
  const home=await worker.fetch(new Request(origin),settings,{});
  assert.equal(home.headers.get('Location'),origin+'/dashboard/');
  const result=await worker.fetch(new Request(settings.APP_ORIGIN+'/dashboard/'),settings,{});
  assert.equal(result.status,404);
});
