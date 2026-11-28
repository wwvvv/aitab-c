import test from 'node:test';
import assert from 'node:assert/strict';
import {signRuntimeServiceProof, verifyRuntimeServiceProof, RUNTIME_SERVICE_PROOF_TTL_MS} from '../src/pg/runtime-service-proof.mjs';

const env={CSRF_SECRET:'proof-test-secret-with-more-than-32-characters'};
const claims={appId:'app-one',sessionId:'session-one',releaseId:'release-one',scope:'published'};

test('runtime proof binds app, session, release and scope until its signed expiry',()=>{
  const now=Date.now();const token=signRuntimeServiceProof(env,claims,now);
  assert.deepEqual(verifyRuntimeServiceProof(env,token,now+1000),{...claims,expiresAt:now+RUNTIME_SERVICE_PROOF_TTL_MS});
  assert.equal(verifyRuntimeServiceProof(env,token,now+RUNTIME_SERVICE_PROOF_TTL_MS),null);
  assert.equal(verifyRuntimeServiceProof({...env,CSRF_SECRET:'different-secret-with-more-than-32-characters'},token,now),null);
  assert.equal(verifyRuntimeServiceProof(env,`${token}x`,now),null);
});

test('missing secret omits proof rather than blocking legacy ticket exchange',()=>{
  assert.equal(signRuntimeServiceProof({},claims),null);
});
