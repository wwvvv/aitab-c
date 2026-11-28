import test from 'node:test';
import assert from 'node:assert/strict';
import {readCreatorAgreement, signCreatorAgreement, assertCreatorQualified, restrictCreator, createCreatorApp} from '../src/pg/creator-agreement.mjs';

test('agreement operations require the authenticated member id', async () => {
  await assert.rejects(readCreatorAgreement({}, {actorId: ''}), {status: 401});
  await assert.rejects(signCreatorAgreement({}, {actorId: '', version: 'v1', sha256: 'a'.repeat(64)}), {status: 401});
  await assert.rejects(assertCreatorQualified({}, {actorId: ''}), {status: 401});
});

test('agreement and qualification fail closed without direct database configuration', async () => {
  const env = {};
  await assert.rejects(readCreatorAgreement(env, {actorId: 'member-1'}), {status: 503});
  await assert.rejects(signCreatorAgreement(env, {actorId: 'member-1', version: 'v1', sha256: 'a'.repeat(64)}), {status: 503});
  await assert.rejects(assertCreatorQualified(env, {actorId: 'member-1'}), {status: 503});
  await assert.rejects(restrictCreator(env, {memberId: 'member-1', action: 'ban', actorId: 'admin-1'}), {status: 503});
  await assert.rejects(createCreatorApp(env, {actorId: 'member-1', input: {appId: 'new-app', name: 'Draft'}}), {status: 503});
});

test('qualification restrictions accept only ban or revoke', async () => {
  await assert.rejects(restrictCreator({}, {memberId: 'member-1', action: 'grant', actorId: 'admin-1'}), {status: 400});
});
