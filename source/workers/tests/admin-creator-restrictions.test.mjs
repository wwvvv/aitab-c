import test from 'node:test';
import assert from 'node:assert/strict';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {createAdminApi} from '../src/pg/admin-router.mjs';
import {can, rolesFor} from '../src/pg/rbac.mjs';
import {Client} from 'pg';
import {restrictCreator} from '../src/pg/creator-agreement.mjs';

const ACCESS = 'access-assertion-' + 'a'.repeat(24);
const SUBJECT = 'access-subject-creator-test';
const SECRET = 'admin-creator-csrf-secret-'.repeat(2);
const CSRF = csrfFor(SUBJECT, SECRET);
const ORIGIN = 'https://open.aitab.de';
const ENV = {ACCESS_TEAM_DOMAIN: 'aitab.cloudflareaccess.com', ACCESS_AUD_TAG: 'aud', APP_ORIGIN: ORIGIN, CORS_ADMIN_ORIGINS: [ORIGIN]};
const ADMIN = {id: 'admin-1', roles: ['platform_admin']};
const PATH = '/open/api/v1/creators/';

function setup({actor = ADMIN, deny = false} = {}) {
  const calls = {restrictions: [], operations: []};
  const verifyAccess = async ({request}) => {
    if (request.headers.get('Cf-Access-Jwt-Assertion') !== ACCESS) {
      throw Object.assign(new Error('denied'), {status: 403, code: 'ACCESS_DENIED'});
    }
    return {sub: SUBJECT, email: 'admin@aitab.de'};
  };
  const resolveAccessActor = async () => {
    if (!actor) throw Object.assign(new Error('denied'), {status: 403, code: 'NOT_ADMIN'});
    return actor;
  };
  const authorizeOperation = async (_env, input) => {
    calls.operations.push(input.operation);
    if (deny || !can(actor?.roles || [], input.operation)) {
      throw Object.assign(new Error('denied'), {status: 403, code: 'ACCESS_DENIED'});
    }
  };
  const handler = createAdminApi({
    env: ENV,
    csrfSecret: SECRET,
    verifyAccess,
    resolveAccessActor,
    authorizeOperation,
    creatorRestrictions: {
      async restrictCreator(env, input) {
        calls.restrictions.push({env, ...input});
        return {memberId: input.memberId, qualified: false, restriction: input.action};
      },
    },
  });
  return {handler, calls};
}

function request(action, {body = {memberId: 'target-member', reason: 'policy breach'}, csrf = CSRF, origin = ORIGIN, access = ACCESS} = {}) {
  const headers = new Headers({'Content-Type': 'application/json'});
  if (origin) headers.set('Origin', origin);
  if (csrf) headers.set('X-CSRF-Token', csrf);
  if (access) headers.set('Cf-Access-Jwt-Assertion', access);
  return new Request(`${ORIGIN}${PATH}${action}`, {method: 'POST', headers, body: JSON.stringify(body)});
}

test('admin restriction operations are platform-admin only and expose no grant permission', () => {
  assert.deepEqual(rolesFor('admin.creator.restrict'), ['platform_admin']);
  assert.equal(can(['platform_admin'], 'admin.creator.restrict'), true);
  for (const role of ['app_reviewer', 'operations', 'support', 'finance']) {
    assert.equal(can([role], 'admin.creator.restrict'), false);
  }
  assert.equal(can(['platform_admin'], 'admin.creator.grant'), false);
});

test('platform admin can ban or revoke qualification through audited, CSRF-protected routes', async () => {
  for (const action of ['ban', 'revoke']) {
    const {handler, calls} = setup();
    const response = await handler(request(action));
    const {data} = await response.json();
    assert.equal(data.memberId, 'target-member');
    assert.equal(data.qualified, false);
    assert.equal(data.restriction, action);
    assert.equal(typeof data.requestId, 'string');
    assert.equal(calls.operations[0], 'admin.creator.restrict');
    assert.equal(calls.restrictions.length, 1);
    assert.deepEqual(calls.restrictions[0], {
      env: ENV, memberId: 'target-member', action,
      actorId: ADMIN.id, requestId: calls.restrictions[0].requestId, reason: 'policy breach',
    });
  }
});

test('creator restrictions reject missing identity or reason and unknown activation routes', async () => {
  const {handler, calls} = setup();
  for (const body of [{reason: 'x'}, {memberId: 'target-member'}, {memberId: ' ', reason: 'x'}, {memberId: 'x', reason: ' '}, {memberId: 'x', reason: 'x', qualified: true}]) {
    const response = await handler(request('ban', {body}));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'BAD_INPUT');
  }
  const activation = await handler(request('grant'));
  assert.equal(activation.status, 404);
  assert.equal((await activation.json()).error.code, 'NOT_FOUND');
  assert.equal(calls.restrictions.length, 0);
});

test('restriction writes require admin CSRF, same-origin request, and platform RBAC', async () => {
  const missingCsrf = setup();
  assert.equal((await missingCsrf.handler(request('ban', {csrf: null}))).status, 403);
  assert.equal(missingCsrf.calls.restrictions.length, 0);

  const crossOrigin = setup();
  assert.equal((await crossOrigin.handler(request('ban', {origin: 'https://attacker.example'}))).status, 403);
  assert.equal(crossOrigin.calls.restrictions.length, 0);

  const denied = setup({actor: {...ADMIN, roles: ['operations']}});
  const response = await denied.handler(request('revoke'));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'ACCESS_DENIED');
  assert.equal(denied.calls.restrictions.length, 0);
});

test('publish, rollback, role and restriction mutations require CSRF before dispatch',async()=>{
  for(const [method,path] of [['POST','releases/sample/publish'],['POST','apps/sample/rollback'],['POST','roles'],['DELETE','roles'],['POST','creators/ban'],['POST','creators/unban']]){
    const {handler,calls}=setup();
    const response=await handler(new Request(`${ORIGIN}/open/api/v1/${path}`,{method,headers:{Origin:ORIGIN,'Cf-Access-Jwt-Assertion':ACCESS,'Content-Type':'application/json'},body:'{}'}));
    assert.equal(response.status,403,`${method} ${path}`);
    assert.deepEqual(calls.operations,[]);
  }
});

test('unban accepts only a latest ban and never clears a revoked qualification', async t => {
  const events=[];
  let restricted=false;
  t.mock.method(Client.prototype,'connect',async()=>{});
  t.mock.method(Client.prototype,'end',async()=>{});
  t.mock.method(Client.prototype,'query',async(sql, args)=>{
    if(sql.startsWith('SELECT action')) return {rows:events.slice(-1).map(action=>({action}))};
    if(sql.startsWith('INSERT INTO aitab_lite.audit_events')) events.push(args[1]);
    if(sql.startsWith('INSERT INTO aitab_lite.creator_qualification')) restricted=true;
    if(sql.startsWith('UPDATE aitab_lite.creator_qualification')) restricted=false;
    return {rowCount:1,rows:[{restricted}]};
  });
  const env={HYPERDRIVE_DIRECT:{connectionString:'postgres://localhost/test'}};
  const apply=action=>restrictCreator(env,{action,memberId:'creator',actorId:'admin'});
  await assert.rejects(apply('unban'),{status:409});
  await apply('ban'); await apply('revoke');
  await assert.rejects(apply('unban'),{status:409});
  assert.equal(restricted,true);
  await apply('ban'); await apply('unban');
  await assert.rejects(apply('unban'),{status:409});
  assert.deepEqual(events,['creator.ban','creator.revoke','creator.ban','creator.unban']);
});
