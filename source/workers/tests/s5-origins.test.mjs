import test from 'node:test';
import assert from 'node:assert/strict';
import {corsHeaders,preflight} from '../src/security/cors.mjs';

test('CORS requires explicit exact origins for real and preflight responses',()=>{
  const own='https://aitab-s5.os-063.workers.dev';
  const request=(origin,method='GET')=>new Request(own+'/api/v1/auth/login',{method,headers:{Origin:origin}});
  const legacyCreator=new URL('https://web.aitab.de');
  legacyCreator.hostname=legacyCreator.hostname.replace(/^web\./,'creator.');
  const rejected=[ 'https://other.os-063.workers.dev',own+'.example.org','https://web.aitab.de',legacyCreator.origin,
    'http://127.0.0.1:8787',own+'/path','null',own+':444' ];
  const unconfigured={APP_ORIGIN:'http://127.0.0.1:8787'};
  for(const origin of [own,...rejected]){
    for(const method of ['GET','OPTIONS']){
      const headers=method==='OPTIONS'?preflight(unconfigured,request(origin,method)).headers:corsHeaders(unconfigured,request(origin,method));
      assert.equal(headers.has('Access-Control-Allow-Origin'),false,`${method} ${origin}`);
      assert.equal(headers.has('Access-Control-Allow-Credentials'),false,`${method} ${origin}`);
    }
  }
  const invalidConfig=[['*'],['https://*.aitab.de'],[null],['null'],[own+'/path'],[own+'.example.org'],[own+':444']];
  for(const configured of invalidConfig){
    const env={CORS_USER_ORIGINS:configured};
    for(const method of ['GET','OPTIONS']){
      const headers=method==='OPTIONS'?preflight(env,request(own,method)).headers:corsHeaders(env,request(own,method));
      assert.equal(headers.has('Access-Control-Allow-Origin'),false,`${method} ${JSON.stringify(configured)}`);
      assert.equal(headers.has('Access-Control-Allow-Credentials'),false,`${method} ${JSON.stringify(configured)}`);
    }
  }
  for(const method of ['GET','OPTIONS']){
    const env={CORS_USER_ORIGINS:[own]};
    const headers=method==='OPTIONS'?preflight(env,request(own,method)).headers:corsHeaders(env,request(own,method));
    assert.equal(headers.get('Access-Control-Allow-Origin'),own);
    assert.equal(headers.get('Access-Control-Allow-Credentials'),'true');
  }
  assert.equal(corsHeaders({CORS_ADMIN_ORIGINS:[own]},request(own),'user').has('Access-Control-Allow-Origin'),false);
  assert.equal(corsHeaders({CORS_USER_ORIGINS:[own]},request(own),'admin').has('Access-Control-Allow-Origin'),false);
});
