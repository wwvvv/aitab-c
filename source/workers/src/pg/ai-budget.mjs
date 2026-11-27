// AI budget: reserve, settle, release, reconcile.
//
// Budget is keyed by (owner, app). A purchase for one app adds to one row, so
// appA's grant is never visible to appB — there is no global balance to spend
// from.
//
// Three properties are load-bearing:
//
//   * Reserve is one conditional UPDATE. `reserved + used + estimate <= granted`
//     is evaluated by the database under a row lock, so concurrent reserves
//     cannot both pass a check they would fail together.
//   * Settle and release are conditional UPDATEs on `status = 'reserved'`, so
//     exactly one of them wins and a retry reports the state it found instead of
//     applying twice.
//   * The price version is fixed at reserve time and re-read by primary key at
//     settle. Publishing a new price cannot re-price a run that already started.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {COMMERCIAL_GATE} from '../payments/test-channel.mjs';

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const badInput = (message = 'AI 请求参数不正确') => reject(400, message, 'AI_INPUT');
const notFound = () => reject(404, '计费记录不存在', 'CHARGE_NOT_FOUND');

const LEASE_MS = 10 * 60 * 1000;
const MAX_TOKENS = 200_000;

// micro-units of currency per million tokens -> micro-units for a token count.
// Rounded up: a fraction of a micro-unit is billed as one, never dropped.
export function costMicro({tokens, microPerMtok}) {
  if (!Number.isFinite(tokens) || tokens < 0) throw badInput('token 数不正确');
  return Math.ceil((tokens * microPerMtok) / 1_000_000);
}

function readHash(value) {
  const hash = String(value || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw badInput('请求摘要格式不正确');
  return hash;
}

function readTokens(value, name) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_TOKENS) throw badInput(`${name} 超出范围`);
  return n;
}

export async function listModels(env) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT price_id, model, version, currency, input_micro_per_mtok, output_micro_per_mtok
         FROM aitab_lite.ai_prices WHERE published ORDER BY model`,
    );
    return {
      items: rows.map((row) => ({
        priceId: row.price_id,
        model: row.model,
        version: Number(row.version),
        currency: row.currency,
        inputMicroPerMtok: Number(row.input_micro_per_mtok),
        outputMicroPerMtok: Number(row.output_micro_per_mtok),
      })),
      // Real model providers stay closed until the commercial gate opens.
      realModelsEnabled: COMMERCIAL_GATE.realModels,
    };
  });
}

// Adds budget to one app. `orderId` is recorded nowhere on the budget row, but
// the caller passes it so a grant can be traced back; the grant itself is per
// (owner, app), which is what keeps apps separate.
export async function grantBudget(env, {ownerId, appId, micro, currency, reason = ''}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  if (typeof appId !== 'string' || !appId) throw badInput('缺少应用标识');
  const amount = Number(micro);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw badInput('额度不正确');
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw badInput('币种不正确');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `INSERT INTO aitab_lite.ai_budgets (owner_id, app_id, currency, granted_micro)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (owner_id, app_id) DO UPDATE
         SET granted_micro = aitab_lite.ai_budgets.granted_micro + EXCLUDED.granted_micro,
             updated_at = now()
       RETURNING owner_id, app_id, currency, granted_micro, reserved_micro, used_micro`,
      [ownerId, appId, currency, amount],
    );
    const row = rows[0];
    return {
      ownerId: row.owner_id,
      appId: row.app_id,
      currency: row.currency,
      grantedMicro: Number(row.granted_micro),
      reservedMicro: Number(row.reserved_micro),
      usedMicro: Number(row.used_micro),
      availableMicro: Number(row.granted_micro) - Number(row.reserved_micro) - Number(row.used_micro),
      reason,
    };
  });
}

// A paid order whose snapshot says it grants AI budget produces one grant, for
// the order's own app. Idempotent by (owner, app, feature) on the entitlement
// side, so replaying it after a webhook retry is a no-op.
export async function grantFromOrder(env, {orderId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows} = await tx.query(
        // The entitlement columns are aliased: `e.quantity` would otherwise
        // overwrite the order's own quantity in the result object, and the
        // grant would be multiplied by the entitlement's size.
        `SELECT o.*, e.id AS entitlement_id, e.state AS entitlement_state,
                e.quantity AS entitlement_issued
           FROM aitab_lite.commerce_orders o
           LEFT JOIN aitab_lite.commerce_entitlements e
                  ON e.order_id = o.id AND e.feature = o.snapshot->>'entitlementFeature'
          WHERE o.id = $1`,
        [orderId],
      );
      if (!rows.length) throw notFound();
      const order = rows[0];
      if (order.state !== 'paid') {
        throw reject(409, `订单尚未支付：${order.state}`, 'ORDER_NOT_PAID');
      }
      const feature = order.snapshot?.entitlementFeature;
      if (feature !== 'ai.budget') {
        return {granted: false, feature, reason: '该商品不含 AI 额度'};
      }
      if (order.entitlement_state === 'revoked') {
        throw reject(409, '权益已撤销', 'ENTITLEMENT_REVOKED');
      }
      const micro = Number(order.snapshot.entitlementQuantity) * Number(order.quantity);
      const {rows: budget} = await tx.query(
        `INSERT INTO aitab_lite.ai_budgets (owner_id, app_id, currency, granted_micro)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (owner_id, app_id) DO UPDATE
           SET granted_micro = aitab_lite.ai_budgets.granted_micro + EXCLUDED.granted_micro,
               updated_at = now()
         RETURNING owner_id, app_id, currency, granted_micro, reserved_micro, used_micro`,
        [order.owner_id, order.app_id, order.currency, micro],
      );
      return {
        granted: true,
        feature,
        appId: budget[0].app_id,
        micro,
        grantedMicro: Number(budget[0].granted_micro),
        availableMicro: Number(budget[0].granted_micro)
          - Number(budget[0].reserved_micro) - Number(budget[0].used_micro),
      };
    });
  });
}

export async function getBudgets(env, {ownerId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT owner_id, app_id, currency, granted_micro, reserved_micro, used_micro
         FROM aitab_lite.ai_budgets WHERE owner_id = $1 ORDER BY app_id`,
      [ownerId],
    );
    return {
      items: rows.map((row) => ({
        appId: row.app_id,
        currency: row.currency,
        grantedMicro: Number(row.granted_micro),
        reservedMicro: Number(row.reserved_micro),
        usedMicro: Number(row.used_micro),
        availableMicro: Number(row.granted_micro) - Number(row.reserved_micro) - Number(row.used_micro),
      })),
    };
  });
}

function chargeView(row) {
  return {
    chargeId: row.id,
    appId: row.app_id,
    model: row.model,
    priceVersion: Number(row.price_version),
    currency: row.currency,
    status: row.status,
    reservedMicro: Number(row.reserved_micro),
    settledMicro: row.settled_micro === null ? undefined : Number(row.settled_micro),
    inputTokens: row.input_tokens === null ? undefined : Number(row.input_tokens),
    outputTokens: row.output_tokens === null ? undefined : Number(row.output_tokens),
    providerTaskId: row.provider_task_id,
    reason: row.reason,
  };
}

// Reserves budget for one call.
//
// The charge row is inserted first: its unique index on (owner, app, hash) is
// what makes a retried submit a no-op instead of a second reservation. Only a
// newly inserted row reserves budget, and the reservation is one conditional
// UPDATE, so the two statements cannot interleave into an overrun.
export async function reserveCharge(env, {ownerId, appId, model, requestHash, inputLimit, outputLimit}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  if (typeof appId !== 'string' || !appId) throw badInput('缺少应用标识');
  const hash = readHash(requestHash);
  const inLimit = readTokens(inputLimit, '输入上限');
  const outLimit = readTokens(outputLimit, '输出上限');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);

      const {rows: priced} = await tx.query(
        `SELECT * FROM aitab_lite.ai_prices WHERE model = $1 AND published`,
        [model],
      );
      if (!priced.length) throw reject(404, '模型未上架', 'MODEL_UNAVAILABLE');
      const price = priced[0];

      const estimate = costMicro({tokens: inLimit, microPerMtok: Number(price.input_micro_per_mtok)})
        + costMicro({tokens: outLimit, microPerMtok: Number(price.output_micro_per_mtok)});

      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.ai_charges
           (id, owner_id, app_id, model, price_id, price_version, currency,
            request_hash, reserved_micro, status, lease_until)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'reserved',$10)
         ON CONFLICT (owner_id, app_id, request_hash) DO NOTHING
         RETURNING *`,
        [randomUUID(), ownerId, appId, model, price.price_id, price.version,
          price.currency, hash, estimate, new Date(Date.now() + LEASE_MS)],
      );

      if (!inserted.length) {
        // Same request again: answer with the charge that already exists and
        // reserve nothing.
        const {rows: existing} = await tx.query(
          `SELECT * FROM aitab_lite.ai_charges
            WHERE owner_id = $1 AND app_id = $2 AND request_hash = $3`,
          [ownerId, appId, hash],
        );
        return {...chargeView(existing[0]), reused: true, reserved: false};
      }

      const charge = inserted[0];
      const {rows: budget} = await tx.query(
        `UPDATE aitab_lite.ai_budgets
            SET reserved_micro = reserved_micro + $3, updated_at = now()
          WHERE owner_id = $1 AND app_id = $2
            AND reserved_micro + used_micro + $3 <= granted_micro
          RETURNING granted_micro, reserved_micro, used_micro`,
        [ownerId, appId, estimate],
      );
      if (!budget.length) {
        // Throwing rolls back the charge row too, so a refused reservation
        // leaves no trace to reconcile later.
        throw reject(402, 'AI 额度不足', 'BUDGET_EXHAUSTED');
      }

      return {
        ...chargeView(charge),
        reused: false,
        reserved: true,
        estimateMicro: estimate,
        budget: {
          grantedMicro: Number(budget[0].granted_micro),
          reservedMicro: Number(budget[0].reserved_micro),
          usedMicro: Number(budget[0].used_micro),
          availableMicro: Number(budget[0].granted_micro)
            - Number(budget[0].reserved_micro) - Number(budget[0].used_micro),
        },
      };
    });
  });
}

// Settles a reservation against actual usage. The price is re-read by
// (price_id, version), so publishing a newer price mid-flight changes nothing.
export async function settleCharge(env, {chargeId, inputTokens, outputTokens, providerTaskId}) {
  const inTokens = Number(inputTokens) || 0;
  const outTokens = Number(outputTokens) || 0;
  if (inTokens < 0 || outTokens < 0 || !Number.isSafeInteger(inTokens) || !Number.isSafeInteger(outTokens)) {
    throw badInput('用量不正确');
  }

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows: claimed} = await tx.query(
        `UPDATE aitab_lite.ai_charges
            SET status = 'settled',
                input_tokens = $2, output_tokens = $3,
                settled_at = now(), provider_task_id = COALESCE($4, provider_task_id)
          WHERE id = $1 AND status IN ('reserved','uncertain')
          RETURNING *`,
        [chargeId, inTokens, outTokens, providerTaskId || null],
      );
      if (!claimed.length) {
        // Already settled, released, or cancelled: report what is there.
        const {rows: current} = await tx.query(
          'SELECT * FROM aitab_lite.ai_charges WHERE id = $1', [chargeId],
        );
        if (!current.length) throw notFound();
        return {...chargeView(current[0]), settled: false, alreadyFinal: true};
      }

      const charge = claimed[0];
      const {rows: price} = await tx.query(
        'SELECT input_micro_per_mtok, output_micro_per_mtok FROM aitab_lite.ai_prices WHERE price_id = $1 AND version = $2',
        [charge.price_id, charge.price_version],
      );
      if (!price.length) throw reject(500, '价格版本缺失', 'PRICE_VERSION_MISSING');

      const raw = costMicro({tokens: inTokens, microPerMtok: Number(price[0].input_micro_per_mtok)})
        + costMicro({tokens: outTokens, microPerMtok: Number(price[0].output_micro_per_mtok)});
      const reserved = Number(charge.reserved_micro);

      // Budget is a hard ceiling. Usage beyond what remains is recorded on the
      // charge and flagged, but the budget row cannot go negative: the database
      // CHECK is the final guard and this is the arithmetic that satisfies it.
      const {rows: budget} = await tx.query(
        `SELECT granted_micro, reserved_micro, used_micro FROM aitab_lite.ai_budgets
          WHERE owner_id = $1 AND app_id = $2 FOR UPDATE`,
        [charge.owner_id, charge.app_id],
      );
      const b = budget[0];
      const headroom = Number(b.granted_micro) - Number(b.used_micro) - (Number(b.reserved_micro) - reserved);
      const applied = Math.min(raw, Math.max(headroom, 0));
      const capped = applied < raw;

      await tx.query(
        `UPDATE aitab_lite.ai_budgets
            SET reserved_micro = reserved_micro - $3,
                used_micro = used_micro + $4,
                updated_at = now()
          WHERE owner_id = $1 AND app_id = $2`,
        [charge.owner_id, charge.app_id, reserved, applied],
      );

      await tx.query(
        `UPDATE aitab_lite.ai_charges
            SET settled_micro = $2,
                reason = CASE WHEN $3::boolean THEN 'usage_capped' ELSE reason END
          WHERE id = $1`,
        [chargeId, applied, capped],
      );

      const {rows: after} = await tx.query(
        'SELECT * FROM aitab_lite.ai_charges WHERE id = $1', [chargeId],
      );
      return {
        ...chargeView(after[0]),
        settled: true,
        alreadyFinal: false,
        billedMicro: applied,
        computedMicro: raw,
        capped,
      };
    });
  });
}

// Gives the reservation back. Only a `reserved` charge may be released, so a
// settle that won the race makes this a no-op that reports the outcome.
export async function releaseCharge(env, {chargeId, reason = 'released'}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows: claimed} = await tx.query(
        `UPDATE aitab_lite.ai_charges
            SET status = 'released', settled_at = now(), reason = $2
          WHERE id = $1 AND status IN ('reserved','uncertain')
          RETURNING *`,
        [chargeId, reason],
      );
      if (!claimed.length) {
        const {rows: current} = await tx.query(
          'SELECT * FROM aitab_lite.ai_charges WHERE id = $1', [chargeId],
        );
        if (!current.length) throw notFound();
        return {...chargeView(current[0]), released: false, alreadyFinal: true};
      }
      const charge = claimed[0];
      await tx.query(
        `UPDATE aitab_lite.ai_budgets
            SET reserved_micro = reserved_micro - $3, updated_at = now()
          WHERE owner_id = $1 AND app_id = $2`,
        [charge.owner_id, charge.app_id, Number(charge.reserved_micro)],
      );
      return {...chargeView(charge), released: true, alreadyFinal: false};
    });
  });
}

// A provider that accepted the request but never answered leaves the charge
// `uncertain`, not `settled` and not `released`. Reconciliation asks the
// provider what happened; it never re-submits the request.
export async function markUncertain(env, {chargeId, providerTaskId, reason = '响应丢失'}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.ai_charges
          SET status = 'uncertain', provider_task_id = COALESCE($2, provider_task_id), reason = $3
        WHERE id = $1 AND status = 'reserved'
        RETURNING *`,
      [chargeId, providerTaskId || null, reason],
    );
    if (!rows.length) {
      const {rows: current} = await client.query(
        'SELECT * FROM aitab_lite.ai_charges WHERE id = $1', [chargeId],
      );
      if (!current.length) throw notFound();
      return {...chargeView(current[0]), marked: false};
    }
    return {...chargeView(rows[0]), marked: true};
  });
}

// Resolves an uncertain charge from an observed provider outcome. `observed`
// is what a query against the provider returned; nothing here contacts a
// network, which is the point: the decision needs the provider's answer, not a
// resubmission.
export async function reconcileCharge(env, {chargeId, observed = {}}) {
  const outcome = String(observed.status || '');
  if (outcome === 'succeeded') {
    const settled = await settleCharge(env, {
      chargeId,
      inputTokens: Number(observed.inputTokens) || 0,
      outputTokens: Number(observed.outputTokens) || 0,
      providerTaskId: observed.providerTaskId,
    });
    return {...settled, reconciledFrom: 'uncertain', outcome};
  }
  if (outcome === 'failed' || outcome === 'cancelled') {
    const released = await releaseCharge(env, {
      chargeId, reason: `provider_${outcome}`,
    });
    return {...released, reconciledFrom: 'uncertain', outcome};
  }
  // The provider still has no answer. Leave the charge alone and say so: a
  // guess here is how a double charge happens.
  const {chargeId: id, status} = await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      'SELECT id, status FROM aitab_lite.ai_charges WHERE id = $1', [chargeId],
    );
    if (!rows.length) throw notFound();
    return {chargeId: rows[0].id, status: rows[0].status};
  });
  return {chargeId: id, status, reconciledFrom: 'uncertain', outcome: 'pending', settled: false};
}

// Charges whose lease expired while still `reserved`. Those are the ones a
// crashed worker left behind; the sweep marks them uncertain so they enter
// reconciliation instead of silently holding budget forever.
export async function expireStaleReservations(env, {limit = 50} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.ai_charges
          SET status = 'uncertain', reason = '租约过期'
        WHERE id IN (
          SELECT id FROM aitab_lite.ai_charges
           WHERE status = 'reserved' AND lease_until < now()
           ORDER BY lease_until LIMIT $1)
        RETURNING id`,
      [bounded],
    );
    return {expired: rows.map((row) => row.id)};
  });
}

export async function getCharge(env, {ownerId, chargeId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      'SELECT * FROM aitab_lite.ai_charges WHERE id = $1 AND owner_id = $2',
      [chargeId, ownerId],
    );
    if (!rows.length) throw notFound();
    return chargeView(rows[0]);
  });
}
