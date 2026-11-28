import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {checkAccessConfig} from '../../../tools/check-worker-access-config.mjs';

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
