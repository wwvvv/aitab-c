import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {checkAccessConfig} from '../../../tools/check-worker-access-config.mjs';
import {checkProductionConfig} from '../../../tools/check-production-config.mjs';

test('tracked deploy configuration is allowed; local JWKS or team in any environment is not',async()=>{
  const config=JSON.parse(await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
  checkAccessConfig(config);
  for(const scope of [config,config.env.s5]) {
    for(const [key,value] of Object.entries({ACCESS_TEAM_DOMAIN:'localhost:19000',ACCESS_JWKS_URL:'https://localhost:19000/cdn-cgi/access/certs'})) {
      assert.throws(()=>checkAccessConfig({env:{stage:{...scope,vars:{...scope.vars,[key]:value}}}}),/Unapproved Access/);
      assert.throws(()=>checkAccessConfig({...scope,vars:{...scope.vars,[key]:value}}),/Unapproved Access/);
    }
  }
});

test('production template blocks unfilled bindings, loopback targets and explicit JWKS URLs',async()=>{
  const template=await readFile(new URL('../wrangler.production.jsonc',import.meta.url),'utf8');
  assert.throws(()=>checkProductionConfig(JSON.parse(template)),/需填写有效值/);
  const filled=JSON.parse(template.replace('<ACCESS_TEAM_DOMAIN>','example.cloudflareaccess.com').replace('<RUNTIME_NAMESPACE_ID>','10').replace('<PUBLIC_PROXY_NAMESPACE_ID>','20').replace(/<[A-Z_]+>/g,'test-value'));
  checkProductionConfig(filled);
  const [runtime,proxy]=filled.ratelimits;
  for(const ratelimits of [[runtime],[runtime,proxy,proxy],[runtime,{...proxy,namespace_id:'10'}],[runtime,{...proxy,namespace_id:'invalid'}]]) {
    assert.throws(()=>checkProductionConfig({...filled,ratelimits}),/namespace_id/);
  }
  for(const target of ['https://open.localhost/path','http://127.2.3.4/','http://[::1]/','http://2130706433/']){
    assert.throws(()=>checkProductionConfig({...filled,vars:{...filled.vars,APP_ORIGIN:target}}),/需填写有效值/);
  }
  assert.throws(()=>checkProductionConfig({...filled,vars:{...filled.vars,ACCESS_JWKS_URL:'https://example.org/keys'}}),/禁止/);
});
