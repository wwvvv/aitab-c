import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {corsHeaders,assertCsrf} from '../src/security/cors.mjs';

const {env:{s5:{vars}}}=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
test('S5 preflight and login accept only the exact test origin and never the admin scope',()=>{
  const own='https://aitab-s5.os-063.workers.dev';
  for(const origin of [own,'https://other.os-063.workers.dev',own+'.example.org','https://web.aitab.de','http://127.0.0.1:8787',own+'/path','null']){
    const request=new Request(own+'/api/v1/auth/login',{method:'POST',headers:{Origin:origin}});
    assert.equal(corsHeaders(vars,request).get('Access-Control-Allow-Origin'),origin===own?own:null);
    assert.equal(corsHeaders(vars,request,'admin').has('Access-Control-Allow-Origin'),false);
    const login=()=>assertCsrf(vars,request,{requireToken:false});
    if(origin===own)login();else assert.throws(login,{status:403});
  }
  assert.equal(corsHeaders({},new Request(own,{headers:{Origin:own}})).has('Access-Control-Allow-Origin'),false);
});
