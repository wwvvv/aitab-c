import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import worker from '../src/index.mjs';
import {resetCertsCache} from '../src/security/access.mjs';

const origin='https://aitab-s5.os-063.workers.dev',issuer='https://test-team.cloudflareaccess.com';
const env={APP_ORIGIN:origin,CSRF_SECRET:'x'.repeat(40),ACCESS_AUD_TAG:'s5-test',ACCESS_TEAM_DOMAIN:new URL(issuer).hostname};
const pair=generateKeyPairSync('rsa',{modulusLength:2048});
const key={...pair.publicKey.export({format:'jwk'}),kid:'current'};
const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function token(claims={},kid=key.kid){
 const part=encode({alg:'RS256',kid})+'.'+encode({iss:issuer,aud:[env.ACCESS_AUD_TAG],email:'test@example.invalid',exp:Date.now()/1000+300,...claims});
 return part+'.'+sign('RSA-SHA256',Buffer.from(part),pair.privateKey).toString('base64url');
}
const request=(jwt,config=env)=>worker.fetch(new Request(origin+'/healthz',{headers:jwt?{'Cf-Access-Jwt-Assertion':jwt}:{}}),config,{});

test('S5 rejects unverified requests before dispatch and accepts exactly its signed Access identity',async t=>{
 resetCertsCache();t.after(resetCertsCache);
 t.mock.method(globalThis,'fetch',async(url)=>{assert.equal(url,issuer+'/cdn-cgi/access/certs');return Response.json({keys:[key]});});
 for(const jwt of [undefined,'not-a-jwt',token({iss:'https://not-'+issuer.slice(8)}),token({aud:'other'}),token({exp:1}),token({nbf:Date.now()/1000+3600}),token({},'unknown'),token().split('.').slice(0,2).join('.')+'.AA']){
  const r=await request(jwt);assert.equal(r.status,403);assert.equal(r.headers.get('cache-control'),'no-store');
 }
 assert.equal((await request(token(),{...env,ACCESS_TEAM_DOMAIN:undefined})).status,403);
 assert.equal((await request(token(),{...env,ACCESS_AUD_TAG:undefined})).status,403);
 const valid=await request(token());assert.equal(valid.status,200);assert.equal((await valid.json()).ok,true);
});
