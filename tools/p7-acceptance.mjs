// P7 acceptance: orders, webhooks, ledger, AI budget, jobs.
//
// Runs against the live worker on :18287 and the isolated database. Webhooks go
// through the real HTTP path with a real signature so the raw-body verification
// is exercised; budget, job and reconciliation calls run in-process because they
// are worker-internal operations the browser never reaches.
//
// Usage: node tools/p7-acceptance.mjs [--base http://127.0.0.1:18287]
import {spawnSync} from 'node:child_process';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {ledgerIntegrity} from '../source/workers/src/pg/commerce.mjs';
import {
  grantBudget, grantFromOrder, reserveCharge, settleCharge, releaseCharge,
  markUncertain, reconcileCharge, expireStaleReservations,
} from '../source/workers/src/pg/ai-budget.mjs';
import {
  enqueueJob, claimJob, completeJob, saveOutput, deliverJobEvent, getJob,
} from '../source/workers/src/pg/jobs.mjs';
import {signBody, buildTestEvent, COMMERCIAL_GATE} from '../source/workers/src/payments/test-channel.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

const results = [];
const record = (id, name, ok, detail) => {
  results.push({id, name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(8)} ${name}  ${detail}`);
};

const psql = (sql) => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

function loadVars(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at === -1) continue;
    const value = trimmed.slice(at + 1).trim();
    out[trimmed.slice(0, at).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

const VARS = loadVars('runtime/workers/.dev.vars');
const SECRET = VARS.PAYMENT_TEST_SECRET || '';
const HOST_ENV = {
  APP_ORIGIN: base,
  ...VARS,
  HYPERDRIVE_DIRECT: {connectionString: (VARS.DATABASE_URL_DIRECT || '').replace('@aitab-v3-pg:5432', '@127.0.0.1:15439')},
};

async function api(path, {method = 'GET', body, cookie, csrf, headers = {}} = {}) {
  const h = {...headers, Origin: base};
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON stays null */ }
  return {status: res.status, json, headers: res.headers};
}

const cookieFrom = (res) => {
  const raw = res.headers.get('set-cookie') || '';
  const first = raw.split(';')[0];
  const i = first.indexOf('=');
  return i === -1 ? '' : first.slice(i + 1);
};

async function signUp(tag) {
  const username = `${tag}${Date.now()}${randomBytes(3).toString('hex')}`;
  const password = `Pw-${randomBytes(9).toString('hex')}`;
  const res = await api('/api/v1/auth/register', {method: 'POST', body: {username, password}});
  const cookie = cookieFrom(res);
  const csrf = (res.json?.data?.csrfToken || '').replace(/[\r\n]/g, '');
  const id = res.json?.data?.user?.id;
  if (!cookie || !csrf || !id) throw new Error(`sign-up failed: ${JSON.stringify(res.json)}`);
  return {username, password, cookie, csrf, id};
}

// Posts a signed webhook. `tamper` flips the signature so the handler sees the
// bytes but not a valid digest.
async function emit(type, providerOrderId, sequence, eventId, {tamper = false} = {}) {
  const raw = buildTestEvent({
    eventId: eventId || `evt_${randomBytes(8).toString('hex')}`,
    type,
    providerOrderId,
    sequence,
  });
  const signature = signBody(SECRET, raw);
  const res = await fetch(`${base}/api/v1/payments/webhook/test`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Payment-Signature': tamper ? `sha256=${'0'.repeat(64)}` : signature,
    },
    body: raw,
    signal: AbortSignal.timeout(60000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON stays null */ }
  return {status: res.status, json, raw};
}

const cleanupOwners = [];

try {
  if (!SECRET) throw new Error('PAYMENT_TEST_SECRET 缺失');

  const buyer = await signUp('p7buyer');
  const other = await signUp('p7other');
  cleanupOwners.push(buyer.id, other.id);

  // ------------------------------------------------------------ P7-01 订单权威
  const idem = `idem-${randomBytes(8).toString('hex')}`;
  const orderRes = await api('/api/v1/commerce/orders', {
    method: 'POST', cookie: buyer.cookie, csrf: buyer.csrf,
    body: {
      appId: 'fixture.reader', sku: 'reader.pro', quantity: 2, idempotencyKey: idem,
      // Everything below is a forgery attempt and must be ignored.
      amountMinor: 1, currency: 'USD', priceVersion: 999,
    },
  });
  const order = orderRes.json?.data;
  const replay = await api('/api/v1/commerce/orders', {
    method: 'POST', cookie: buyer.cookie, csrf: buyer.csrf,
    body: {appId: 'fixture.reader', sku: 'reader.pro', quantity: 2, idempotencyKey: idem},
  });
  const replayOrder = replay.json?.data;

  record('P7-01', '订单权威',
    orderRes.status === 201
      && order.amountMinor === 1980 && order.currency === 'CNY'
      && order.priceVersion === 1 && order.snapshot.unitAmountMinor === 990
      && replayOrder.reused === true && replayOrder.orderId === order.orderId
      && psql(`SELECT count(*) FROM aitab_lite.commerce_orders WHERE owner_id = ${q(buyer.id)}`) === '1',
    `传 amountMinor=1/USD/v999 → 快照 ${order.amountMinor} ${order.currency} v${order.priceVersion}；` +
    `重复提交复用同一订单=${replayOrder.reused}；库内订单 1 条`);

  // -------------------------------------------------------------- P7-02 回调
  const bad = await emit('order.paid', order.providerOrderId, 2, `evt_bad_${randomBytes(4).toString('hex')}`, {tamper: true});
  const badRow = psql(`SELECT signature_ok || '|' || outcome FROM aitab_lite.commerce_events
                        WHERE provider_order_id = ${q(order.providerOrderId)} AND signature_ok = false`);
  const afterBad = psql(`SELECT state FROM aitab_lite.commerce_orders WHERE id = ${q(order.orderId)}`);
  const badEntitlements = psql(`SELECT count(*) FROM aitab_lite.commerce_entitlements WHERE order_id = ${q(order.orderId)}`);

  const paidEventId = `evt_paid_${randomBytes(4).toString('hex')}`;
  const paid = await emit('order.paid', order.providerOrderId, 2, paidEventId);
  const entAfterPaid = psql(`SELECT count(*) || '|' || max(state) FROM aitab_lite.commerce_entitlements WHERE order_id = ${q(order.orderId)}`);
  const dup = await emit('order.paid', order.providerOrderId, 2, paidEventId);
  const entAfterDup = psql(`SELECT count(*) FROM aitab_lite.commerce_entitlements WHERE order_id = ${q(order.orderId)}`);
  const ledgerAfterDup = psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE order_id = ${q(order.orderId)}`);
  const late = await emit('order.created', order.providerOrderId, 1);
  const stateAfterLate = psql(`SELECT state FROM aitab_lite.commerce_orders WHERE id = ${q(order.orderId)}`);

  record('P7-02', '支付回调',
    bad.status === 403 && badRow === 'false|signature_invalid'
      && afterBad === 'created' && badEntitlements === '0'
      && paid.json?.data?.outcome === 'applied' && entAfterPaid === '1|active'
      && dup.json?.data?.outcome === 'duplicate' && entAfterDup === '1' && ledgerAfterDup === '1'
      && late.json?.data?.outcome === 'stale' && stateAfterLate === 'paid',
    `错签名 ${bad.status}（记录 signature_ok=false，订单仍 created，无权益）；` +
    `正确回调 applied，权益 1 条 active；重复 ${dup.json?.data?.outcome}，权益仍 1、账本仍 1；` +
    `乱序 created ${late.json?.data?.outcome}，状态保持 paid`);

  // -------------------------------------------------------------- P7-03 退款
  const refund = await emit('order.refunded', order.providerOrderId, 3);
  const ledgerKinds = psql(`SELECT string_agg(kind || ':' || delta_minor, ',') FROM (
      SELECT kind, delta_minor FROM aitab_lite.commerce_ledger
       WHERE order_id = ${q(order.orderId)} ORDER BY created_at) t`);
  const finalBalance = psql(`SELECT balance_minor FROM aitab_lite.commerce_ledger
                              WHERE order_id = ${q(order.orderId)} ORDER BY created_at DESC LIMIT 1`);
  const entState = psql(`SELECT state FROM aitab_lite.commerce_entitlements WHERE order_id = ${q(order.orderId)}`);
  const integrity = await ledgerIntegrity(HOST_ENV, {ownerId: buyer.id});
  const replayRefund = await emit('order.refunded', order.providerOrderId, 3);

  record('P7-03', '退款账本',
    refund.json?.data?.outcome === 'applied'
      && ledgerKinds === 'payment:1980,refund:-1980'
      && finalBalance === '0' && entState === 'revoked'
      && integrity.balanced === true && integrity.currencies >= 1
      && ['duplicate', 'stale'].includes(replayRefund.json?.data?.outcome)
      && psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE order_id = ${q(order.orderId)}`) === '2',
    `退款 applied；账本 [${ledgerKinds}]，末笔余额 ${finalBalance}；权益 ${entState}；` +
    `账本自检 balanced=${integrity.balanced}（${integrity.currencies} 个币种）；再次退款 ${replayRefund.json?.data?.outcome}`);

  // -------------------------------------------------------- P7-04 应用额度隔离
  const aiIdem = `idem-ai-${randomBytes(8).toString('hex')}`;
  const aiOrder = (await api('/api/v1/commerce/orders', {
    method: 'POST', cookie: buyer.cookie, csrf: buyer.csrf,
    body: {appId: 'fixture.reader', sku: 'ai.pack', quantity: 1, idempotencyKey: aiIdem},
  })).json?.data;
  await emit('order.paid', aiOrder.providerOrderId, 2);
  const granted = await grantFromOrder(HOST_ENV, {orderId: aiOrder.orderId});
  const budgets = (await api('/api/v1/me/ai-budgets', {cookie: buyer.cookie})).json?.data?.items || [];
  const readerBudget = budgets.find((b) => b.appId === 'fixture.reader');
  const puzzleBudget = budgets.find((b) => b.appId === 'fixture.puzzle');
  const crossApp = await reserveCharge(HOST_ENV, {
    ownerId: buyer.id, appId: 'fixture.puzzle', model: 'test-model-small',
    requestHash: sha256(Buffer.from('cross-app')), inputLimit: 1000, outputLimit: 500,
  }).then(() => ({ok: true})).catch((e) => ({ok: false, code: e.code}));

  record('P7-04', '应用额度',
    granted.granted === true && granted.appId === 'fixture.reader' && granted.micro === 5_000_000
      && readerBudget?.grantedMicro === 5_000_000 && readerBudget?.appId === 'fixture.reader'
      && puzzleBudget === undefined
      && crossApp.ok === false && crossApp.code === 'BUDGET_EXHAUSTED',
    `ai.pack 支付后授予 ${granted.micro} micro 给 ${granted.appId}；` +
    `我的额度只有 reader 一行（${readerBudget?.grantedMicro}），无 puzzle 行；` +
    `puzzle 发起预占 → ${crossApp.code}`);

  // -------------------------------------------------------------- P7-05 AI 预算
  await grantBudget(HOST_ENV, {
    ownerId: other.id, appId: 'fixture.puzzle', micro: 1_000_000, currency: 'CNY',
    reason: 'P7-05 隔离预算',
  });

  // Two concurrent reserves of 800k each against 1M: exactly one may pass.
  const burst = await Promise.all([0, 1].map((i) => reserveCharge(HOST_ENV, {
    ownerId: other.id, appId: 'fixture.puzzle', model: 'test-model-small',
    requestHash: sha256(Buffer.from(`burst-${i}-${randomBytes(4)}`)),
    inputLimit: 100_000, outputLimit: 100_000,
  }).then((r) => ({ok: true, ...r})).catch((e) => ({ok: false, code: e.code}))));
  const burstOk = burst.filter((r) => r.ok).length;
  const puzzleBudgetAfter = psql(`SELECT reserved_micro || '|' || used_micro FROM aitab_lite.ai_budgets
                                   WHERE owner_id = ${q(other.id)} AND app_id = 'fixture.puzzle'`);

  const winner = burst.find((r) => r.ok);
  const settledOnce = await settleCharge(HOST_ENV, {
    chargeId: winner.chargeId, inputTokens: 12_000, outputTokens: 3_000,
  });
  const settledTwice = await settleCharge(HOST_ENV, {
    chargeId: winner.chargeId, inputTokens: 12_000, outputTokens: 3_000,
  });
  const releaseAfterSettle = await releaseCharge(HOST_ENV, {chargeId: winner.chargeId});

  // A price published mid-flight must not re-price a charge that is already
  // reserved: settle reads the version the charge names.
  const versioned = await reserveCharge(HOST_ENV, {
    ownerId: buyer.id, appId: 'fixture.reader', model: 'test-model-small',
    requestHash: sha256(Buffer.from(`version-${randomBytes(4)}`)),
    inputLimit: 10_000, outputLimit: 10_000,
  });
  psql(`UPDATE aitab_lite.ai_prices SET published = false WHERE model = 'test-model-small'`);
  psql(`INSERT INTO aitab_lite.ai_prices
          (price_id, model, version, currency, input_micro_per_mtok, output_micro_per_mtok, published)
        VALUES ('aip-test-small-2','test-model-small',2,'CNY',20000000,60000000,true)
        ON CONFLICT (model, version) DO NOTHING`);
  const versionSettled = await settleCharge(HOST_ENV, {
    chargeId: versioned.chargeId, inputTokens: 10_000, outputTokens: 10_000,
  });
  const expectedOld = Math.ceil(10_000 * 2_000_000 / 1e6) + Math.ceil(10_000 * 6_000_000 / 1e6);
  const expectedNew = Math.ceil(10_000 * 20_000_000 / 1e6) + Math.ceil(10_000 * 60_000_000 / 1e6);
  psql(`UPDATE aitab_lite.ai_prices SET published = false WHERE price_id = 'aip-test-small-2'`);
  psql(`UPDATE aitab_lite.ai_prices SET published = true WHERE price_id = 'aip-test-small-1'`);

  const budgetAfterAll = psql(`SELECT reserved_micro || '|' || used_micro || '|' || granted_micro
                                 FROM aitab_lite.ai_budgets
                                WHERE owner_id = ${q(other.id)} AND app_id = 'fixture.puzzle'`);

  record('P7-05', 'AI 预算',
    burstOk === 1 && burst.filter((r) => !r.ok).every((r) => r.code === 'BUDGET_EXHAUSTED')
      && puzzleBudgetAfter.startsWith('800000|0')
      && settledOnce.settled === true && settledOnce.billedMicro === 42_000
      && settledTwice.settled === false && settledTwice.alreadyFinal === true
      && releaseAfterSettle.released === false && releaseAfterSettle.alreadyFinal === true
      && versionSettled.billedMicro === expectedOld && expectedOld !== expectedNew
      && versionSettled.priceVersion === 1,
    `并发 2 次各 800000：成功 ${burstOk}，失败 ${burst.filter((r) => !r.ok).map((r) => r.code).join(',')}；` +
    `预算 reserved|used=${puzzleBudgetAfter}；结算 ${settledOnce.billedMicro} micro，二次结算 alreadyFinal=${settledTwice.alreadyFinal}；` +
    `结算后释放 released=${releaseAfterSettle.released}；v2 发布后仍按 v1 计 ${versionSettled.billedMicro}（v2 应为 ${expectedNew}）；` +
    `最终预算 ${budgetAfterAll.split('|').join('/')}`);

  // ------------------------------------------------------------ P7-06 未知结果
  const uncertainCharge = await reserveCharge(HOST_ENV, {
    ownerId: buyer.id, appId: 'fixture.reader', model: 'test-model-small',
    requestHash: sha256(Buffer.from(`uncertain-${randomBytes(4)}`)),
    inputLimit: 5_000, outputLimit: 5_000,
  });
  const marked = await markUncertain(HOST_ENV, {
    chargeId: uncertainCharge.chargeId, providerTaskId: 'up_task_777',
  });
  const pending = await reconcileCharge(HOST_ENV, {
    chargeId: uncertainCharge.chargeId, observed: {status: 'pending'},
  });
  const beforeReconcile = psql(`SELECT provider_task_id || '|' || count(*) FROM aitab_lite.ai_charges
                                 WHERE owner_id = ${q(buyer.id)} AND status = 'uncertain'
                                 GROUP BY provider_task_id`);
  const reconciled = await reconcileCharge(HOST_ENV, {
    chargeId: uncertainCharge.chargeId,
    observed: {status: 'succeeded', inputTokens: 4_000, outputTokens: 1_000, providerTaskId: 'up_task_777'},
  });
  const reconcileAgain = await reconcileCharge(HOST_ENV, {
    chargeId: uncertainCharge.chargeId,
    observed: {status: 'succeeded', inputTokens: 4_000, outputTokens: 1_000},
  });
  const taskIdAfter = psql(`SELECT provider_task_id FROM aitab_lite.ai_charges WHERE id = ${q(uncertainCharge.chargeId)}`);

  record('P7-06', '未知结果',
    marked.marked === true && marked.status === 'uncertain'
      && pending.outcome === 'pending' && pending.settled === false
      && beforeReconcile === 'up_task_777|1'
      && reconciled.settled === true && reconciled.outcome === 'succeeded'
      && reconcileAgain.settled === false && reconcileAgain.alreadyFinal === true
      && taskIdAfter === 'up_task_777',
    `标记不确定并提供 providerTaskId=${marked.providerTaskId}；查询无结果 → ${pending.outcome} 且未结算；` +
    `已知成功 → 结算 ${reconciled.billedMicro} micro；再次核对 alreadyFinal=${reconcileAgain.alreadyFinal}；` +
    `任务号未被改写（${taskIdAfter}）`);

  // ------------------------------------------------------------ P7-07 任务幂等
  const job = await enqueueJob(HOST_ENV, {
    ownerId: buyer.id,
    input: {operation: 'render.preview', engine: 'workers-ai', appId: 'fixture.reader', projectId: 'p7'},
  });
  const cancelEventId = `evt_job_${randomBytes(4).toString('hex')}`;
  const cancel1 = await deliverJobEvent(HOST_ENV, {jobId: job.jobId, eventId: cancelEventId, type: 'job.cancel'});
  const cancel2 = await deliverJobEvent(HOST_ENV, {jobId: job.jobId, eventId: cancelEventId, type: 'job.cancel'});
  const afterCancel = psql(`SELECT status FROM aitab_lite.jobs WHERE id = ${q(job.jobId)}`);

  const requeued = await deliverJobEvent(HOST_ENV, {
    jobId: job.jobId, eventId: `evt_req_${randomBytes(4).toString('hex')}`, type: 'job.requeue',
  });
  const claim1 = await claimJob(HOST_ENV, {jobId: job.jobId});
  // Expire the lease to model a worker that died mid-run, then let a second
  // worker take over.
  psql(`UPDATE aitab_lite.jobs SET lease_until = now() - interval '1 minute' WHERE id = ${q(job.jobId)}`);
  const claim2 = await claimJob(HOST_ENV, {jobId: job.jobId});
  const staleComplete = await completeJob(HOST_ENV, {
    jobId: job.jobId, fencingToken: claim1.fencingToken, result: {from: 'stale'},
  });
  const freshComplete = await completeJob(HOST_ENV, {
    jobId: job.jobId, fencingToken: claim2.fencingToken, result: {from: 'current'},
  });
  const finalRow = psql(`SELECT status || '|' || (result->>'from') || '|' || fencing_token FROM aitab_lite.jobs WHERE id = ${q(job.jobId)}`);

  record('P7-07', '任务幂等',
    cancel1.outcome === 'cancelled' && cancel2.outcome === 'duplicate' && afterCancel === 'cancel_requested'
      && requeued.outcome === 'requeued'
      && claim1.claimed === true && claim2.claimed === true
      && claim2.fencingToken === claim1.fencingToken + 1
      && staleComplete.applied === false && staleComplete.stale === true
      && freshComplete.applied === true
      && finalRow === `succeeded|current|${claim2.fencingToken}`,
    `重复 cancel 事件：${cancel1.outcome} → ${cancel2.outcome}；requeue ${requeued.outcome}；` +
    `两次 claim fence ${claim1.fencingToken}→${claim2.fencingToken}；旧 fence 完成 applied=${staleComplete.applied}（stale），` +
    `新 fence 完成 applied=${freshComplete.applied}；最终 ${finalRow}`);

  // ------------------------------------------------------------ P7-08 结果可靠
  const chargesBefore = psql(`SELECT count(*) FROM aitab_lite.ai_charges WHERE owner_id = ${q(buyer.id)}`);
  const save1 = await saveOutput(HOST_ENV, {
    jobId: job.jobId, kind: 'result', ref: 'r2://p7/result-1.json', bytes: 1234,
  });
  const save2 = await saveOutput(HOST_ENV, {
    jobId: job.jobId, kind: 'result', ref: 'r2://p7/result-1.json', bytes: 1234,
  });
  const chargesAfter = psql(`SELECT count(*) FROM aitab_lite.ai_charges WHERE owner_id = ${q(buyer.id)}`);
  const outputs = psql(`SELECT count(*) FROM aitab_lite.job_outputs WHERE job_id = ${q(job.jobId)}`);
  const jobView = (await api(`/api/v1/jobs/${job.jobId}`, {cookie: buyer.cookie})).json?.data;

  record('P7-08', '结果可靠',
    save1.created === true && save2.created === false && save2.ref === save1.ref
      && chargesBefore === chargesAfter && outputs === '1'
      && jobView?.status === 'succeeded' && jobView?.outputs?.length === 1,
    `首次保存 created=${save1.created}，重试 created=${save2.created} 且引用相同；` +
    `计费记录 ${chargesBefore}→${chargesAfter}（未重新生成）；库存 1 条输出；作业详情 outputs=${jobView?.outputs?.length}`);

  // ------------------------------------------------------------ P7-09 隐私日志
  const leakedOutbox = psql(`SELECT count(*) FROM aitab_lite.outbox
                              WHERE payload::text ~ '(sk-[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9._-]{10,}|api[_-]?key)'
                                 OR payload::text ~ 'password'`);
  const leakedCharges = psql(`SELECT count(*) FROM aitab_lite.ai_charges
                               WHERE reason ~ '(sk-[A-Za-z0-9]{10,}|Bearer )'`);
  const jobPayload = JSON.stringify(jobView || {});
  const orderPayload = JSON.stringify((await api(`/api/v1/commerce/orders/${order.orderId}`, {cookie: buyer.cookie})).json?.data || {});
  const secretInResponses = /sk-[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9._-]{10,}/.test(jobPayload + orderPayload);
  const secretInSource = psql(`SELECT count(*) FROM aitab_lite.commerce_events WHERE payload::text ~ 'sk-[A-Za-z0-9]{10,}'`);

  record('P7-09', '隐私日志',
    leakedOutbox === '0' && leakedCharges === '0' && secretInResponses === false && secretInSource === '0',
    `outbox 命中 ${leakedOutbox}；计费 reason 命中 ${leakedCharges}；事件 payload 命中 ${secretInSource}；` +
    `订单/作业响应含密钥=${secretInResponses}`);

  // ------------------------------------------------------------ P7-10 商业门禁
  const models = (await api('/api/v1/ai/models')).json?.data;
  const gateOff = COMMERCIAL_GATE.realProvider === false
    && COMMERCIAL_GATE.realModels === false && COMMERCIAL_GATE.withdrawal === false;

  record('P7-10', '商业门禁',
    gateOff && models?.realModelsEnabled === false,
    `门禁 realProvider=${COMMERCIAL_GATE.realProvider} realModels=${COMMERCIAL_GATE.realModels} withdrawal=${COMMERCIAL_GATE.withdrawal}；` +
    `接口回传 realModelsEnabled=${models?.realModelsEnabled}`);

  // ------------------------------------------------------- P7-11 测试通道闭环
  const failIdem = `idem-fail-${randomBytes(8).toString('hex')}`;
  const failOrder = (await api('/api/v1/commerce/orders', {
    method: 'POST', cookie: other.cookie, csrf: other.csrf,
    body: {appId: 'fixture.puzzle', sku: 'puzzle.hint', quantity: 1, idempotencyKey: failIdem},
  })).json?.data;
  const failEvent = await emit('order.failed', failOrder.providerOrderId, 2);
  const failState = psql(`SELECT state FROM aitab_lite.commerce_orders WHERE id = ${q(failOrder.orderId)}`);
  const failLedger = psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE order_id = ${q(failOrder.orderId)}`);

  const releasedCharge = await reserveCharge(HOST_ENV, {
    ownerId: other.id, appId: 'fixture.puzzle', model: 'test-model-small',
    requestHash: sha256(Buffer.from(`release-${randomBytes(4)}`)),
    inputLimit: 5_000, outputLimit: 5_000,
  });
  const released = await releaseCharge(HOST_ENV, {chargeId: releasedCharge.chargeId, reason: '上游失败'});
  const releasedReserved = psql(`SELECT reserved_micro FROM aitab_lite.ai_budgets
                                  WHERE owner_id = ${q(other.id)} AND app_id = 'fixture.puzzle'`);

  const successOrder = (await api('/api/v1/commerce/orders', {
    method: 'POST', cookie: other.cookie, csrf: other.csrf,
    body: {appId: 'fixture.puzzle', sku: 'puzzle.hint', quantity: 1, idempotencyKey: `idem-ok-${randomBytes(6).toString('hex')}`},
  })).json?.data;
  const okEvent = await emit('order.paid', successOrder.providerOrderId, 2);
  const okState = psql(`SELECT state FROM aitab_lite.commerce_orders WHERE id = ${q(successOrder.orderId)}`);
  const okLedger = psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE order_id = ${q(successOrder.orderId)}`);
  const finalIntegrity = await ledgerIntegrity(HOST_ENV, {});

  const traces = {
    payment: psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE kind = 'payment' AND owner_id = ${q(buyer.id)}`),
    refund: psql(`SELECT count(*) FROM aitab_lite.commerce_ledger WHERE kind = 'refund' AND owner_id = ${q(buyer.id)}`),
    settled: psql(`SELECT count(*) FROM aitab_lite.ai_charges WHERE status = 'settled' AND owner_id = ${q(buyer.id)}`),
    released: psql(`SELECT count(*) FROM aitab_lite.ai_charges WHERE status = 'released' AND owner_id = ${q(other.id)}`),
  };

  record('P7-11', '测试通道闭环',
    failEvent.json?.data?.outcome === 'applied' && failState === 'failed' && failLedger === '0'
      && okEvent.json?.data?.outcome === 'applied' && okState === 'paid' && okLedger === '1'
      && released.released === true && releasedReserved === '0'
      && finalIntegrity.balanced === true
      && traces.payment === '2' && traces.refund === '1'
      && Number(traces.settled) >= 1 && traces.released === '1',
    `失败路径 ${failState}（账本 0 行）；成功路径 ${okState}（账本 1 行）；` +
    `额度释放后 reserved=${releasedReserved}；账本自检 balanced=${finalIntegrity.balanced}；` +
    `可查记录 payment=${traces.payment} refund=${traces.refund} settled=${traces.settled} released=${traces.released}`);
} finally {
  for (const id of cleanupOwners) {
    try {
      psql(`DELETE FROM aitab_lite.job_outputs WHERE job_id IN (SELECT id FROM aitab_lite.jobs WHERE owner_id = ${q(id)})`);
      psql(`DELETE FROM aitab_lite.job_events WHERE job_id IN (SELECT id FROM aitab_lite.jobs WHERE owner_id = ${q(id)})`);
      psql(`DELETE FROM aitab_lite.jobs WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.commerce_entitlements WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.commerce_ledger WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.commerce_events WHERE provider_order_id IN
              (SELECT provider_order_id FROM aitab_lite.commerce_orders WHERE owner_id = ${q(id)})`);
      psql(`DELETE FROM aitab_lite.commerce_orders WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.ai_charges WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.ai_budgets WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.outbox WHERE payload::text LIKE ${q(`%${id}%`)}`);
      psql(`DELETE FROM aitab_lite.sessions WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.members WHERE id = ${q(id)}`);
    } catch (error) {
      console.log(`cleanup failed for ${id}: ${error.message}`);
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.map((r) => r.id),
}, null, 2));
process.exit(failed.length ? 1 : 0);
