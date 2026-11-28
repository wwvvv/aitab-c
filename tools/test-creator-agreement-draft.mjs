import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withClient, transaction} from '../source/workers/src/db/pg.mjs';
import {readCreatorAgreement, signCreatorAgreement, assertCreatorQualified} from '../source/workers/src/pg/creator-agreement.mjs';

// Switch the active document only in this named disposable loopback database.
const url = new URL(process.env.AITAB_DRAFT_TEST_DATABASE_URL);
if (url.hostname !== '127.0.0.1' || url.pathname !== '/aitab_s6_draftcheck') throw Error('Dedicated agreement test database required');
const env = {HYPERDRIVE_DIRECT:{connectionString:url.href}};
const actorId = randomUUID(), fixture = `fixture-${actorId}`;
const read = () => readCreatorAgreement(env,{actorId});
const sign = doc => signCreatorAgreement(env,{actorId,version:doc.version,sha256:doc.sha256});
const draft = await read();
assert.equal(draft.version, 'draft-0');
assert.equal(draft.signingOpen, false);
await withClient(env,c=>c.query('INSERT INTO aitab_lite.members(id) VALUES($1)', [actorId]));
await assert.rejects(sign(draft), {code:'CREATOR_AGREEMENT_DRAFT',status:403});
await assert.rejects(assertCreatorQualified(env,{actorId}), {status:403});
await withClient(env,async c=>assert.equal((await c.query('SELECT count(*)::int n FROM aitab_lite.creator_qualification WHERE member_id=$1',[actorId])).rows[0].n,0));
await withClient(env,c=>transaction(c,async tx=>{
  await tx.query('UPDATE aitab_lite.creator_agreement_version SET active=false WHERE version=$1',[draft.version]);
  await tx.query('INSERT INTO aitab_lite.creator_agreement_version(version,content,active) VALUES($1,$2,true)',[fixture,'测试文本，仅用于隔离测试库。']);
}));
try {
  const next = await read();
  assert.equal(next.signingOpen,true);
  await assert.rejects(sign(draft),{status:409});
  assert.equal((await sign(next)).version,fixture);
  assert.equal((await read()).signed,true);
  await assertCreatorQualified(env,{actorId});
} finally {
  await withClient(env,c=>transaction(c,async tx=>{
    await tx.query('UPDATE aitab_lite.creator_agreement_version SET active=false WHERE version=$1',[fixture]);
    await tx.query('UPDATE aitab_lite.creator_agreement_version SET active=true WHERE version=$1',[draft.version]);
  }));
}
console.log('Draft readable; signing denied without record. Replacing version/text enabled signing of the displayed version only. Draft restored.');
