// Commerce: product prices, orders, webhooks, ledger, entitlements.
//
// Four rules hold the money side together.
//
//   1. The order is priced from the database, never from the request. The
//      client sends appId, sku, quantity and an idempotency key; every money
//      field in the snapshot is read here.
//
//   2. A webhook is deduplicated by (provider, event_id) before anything else
//      runs, and the order state machine only moves forward. A redelivered or
//      late event is recorded with its outcome and changes nothing.
//
//   3. The ledger is append-only. A refund is a new negative row, and a unique
//      index makes a second posting for the same order impossible even if the
//      event dedupe were bypassed.
//
//   4. Entitlement writes happen in the same transaction as the state change
//      that earns them, so there is no window where an order is paid and has no
//      entitlement, or the reverse.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {
  verifySignature, webhookSecret, EVENT_STATE, ORDER_RANK, TERMINAL_STATES,
  canTransition, assertProvider, createTestCheckout, TEST_PROVIDER,
} from '../payments/test-channel.mjs';

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const badInput = (message = '订单参数不正确') => reject(400, message, 'ORDER_INPUT');
const notFound = () => reject(404, '订单不存在', 'ORDER_NOT_FOUND');

const MAX_QUANTITY = 10;

function readSku(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9._-]{1,63}$/.test(value)) {
    throw badInput('商品标识不正确');
  }
  return value;
}

function readAppId(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9.-]{2,95}$/.test(value)) {
    throw badInput('应用标识不正确');
  }
  return value;
}

function readQuantity(value) {
  const n = value === undefined ? 1 : Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_QUANTITY) {
    throw badInput('数量超出范围');
  }
  return n;
}

function readIdempotencyKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{8,96}$/.test(value)) {
    throw badInput('请求标识不正确');
  }
  return value;
}

// The running balance for one account in one currency, serialised by a
// transaction-scoped advisory lock. The lock is on (owner, currency) so two
// unrelated accounts never wait for each other, and a crashed request cannot
// leave a session lock behind.
async function lockedBalance(tx, {ownerId, currency}) {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`ledger:${ownerId}:${currency}`]);
  const {rows} = await tx.query(
    `SELECT COALESCE(
       (SELECT balance_minor FROM aitab_lite.commerce_ledger
         WHERE owner_id = $1 AND currency = $2
         ORDER BY created_at DESC, id DESC LIMIT 1), 0) AS balance`,
    [ownerId, currency],
  );
  return Number(rows[0].balance);
}

// Posts one ledger row. `kind` participates in the per-order unique index, so a
// second payment or refund for one order is refused by the database.
async function postLedger(tx, {ownerId, currency, delta, kind, orderId, eventId, appId, reason}) {
  const current = await lockedBalance(tx, {ownerId, currency});
  const next = current + delta;
  if (next < 0) {
    throw reject(409, '账本余额不足', 'LEDGER_NEGATIVE');
  }
  await tx.query(
    `INSERT INTO aitab_lite.commerce_ledger
       (id, owner_id, currency, delta_minor, balance_minor, kind, order_id, event_id, app_id, reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [randomUUID(), ownerId, currency, delta, next, kind, orderId, eventId, appId || '', reason || ''],
  );
  return next;
}

function orderView(row) {
  return {
    orderId: row.id,
    appId: row.app_id,
    sku: row.sku,
    quantity: row.quantity,
    currency: row.currency,
    amountMinor: Number(row.amount_minor),
    state: row.state,
    priceVersion: Number(row.price_version),
    provider: row.provider,
    providerOrderId: row.provider_order_id,
    snapshot: row.snapshot,
    createdAt: new Date(row.created_at).toISOString(),
    paidAt: row.paid_at ? new Date(row.paid_at).toISOString() : null,
    refundedAt: row.refunded_at ? new Date(row.refunded_at).toISOString() : null,
  };
}

// Published prices only. A draft version is invisible until an operator
// publishes it, and publishing a new version leaves old orders untouched.
export async function listProducts(env, {appId = ''} = {}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT p.price_id, p.app_id, p.sku, p.currency, p.amount_minor,
              p.entitlement_kind, p.entitlement_feature, p.entitlement_quantity,
              p.period_days, p.version
         FROM aitab_lite.commerce_prices p
        WHERE p.published AND ($1 = '' OR p.app_id = $1)
        ORDER BY p.app_id, p.sku`,
      [appId],
    );
    return {
      items: rows.map((row) => ({
        priceId: row.price_id,
        appId: row.app_id,
        sku: row.sku,
        currency: row.currency,
        amountMinor: Number(row.amount_minor),
        entitlementKind: row.entitlement_kind,
        entitlementFeature: row.entitlement_feature,
        entitlementQuantity: Number(row.entitlement_quantity),
        periodDays: row.period_days,
        version: Number(row.version),
      })),
    };
  });
}

// Checkout. Every price field comes from `commerce_prices`, and the snapshot is
// what the client saw, so a changed price later cannot move this order.
export async function createOrder(env, {ownerId, input = {}, requestId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  const appId = readAppId(input.appId);
  const sku = readSku(input.sku);
  const quantity = readQuantity(input.quantity);
  const idempotencyKey = readIdempotencyKey(input.idempotencyKey);

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);

      const {rows: priced} = await tx.query(
        `SELECT * FROM aitab_lite.commerce_prices
          WHERE app_id = $1 AND sku = $2 AND published`,
        [appId, sku],
      );
      if (!priced.length) throw reject(404, '商品不存在或未上架', 'PRODUCT_UNAVAILABLE');
      const price = priced[0];

      const amountMinor = Number(price.amount_minor) * quantity;
      const snapshot = {
        appId,
        sku,
        quantity,
        currency: price.currency,
        unitAmountMinor: Number(price.amount_minor),
        amountMinor,
        priceVersion: Number(price.version),
        entitlementKind: price.entitlement_kind,
        entitlementFeature: price.entitlement_feature,
        entitlementQuantity: Number(price.entitlement_quantity),
        periodDays: price.period_days,
        // Recorded so a later dispute can tell which terms the buyer saw.
        pricedAt: new Date().toISOString(),
      };

      const id = randomUUID();
      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.commerce_orders
           (id, owner_id, app_id, price_id, price_version, sku, quantity, currency,
            amount_minor, state, provider, idempotency_key, snapshot)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'created',$10,$11,$12)
         ON CONFLICT (owner_id, idempotency_key) DO NOTHING
         RETURNING *`,
        [id, ownerId, appId, price.price_id, price.version, sku, quantity,
          price.currency, amountMinor, TEST_PROVIDER, idempotencyKey,
          JSON.stringify(snapshot)],
      );

      if (!inserted.length) {
        const {rows: existing} = await tx.query(
          `SELECT * FROM aitab_lite.commerce_orders
            WHERE owner_id = $1 AND idempotency_key = $2`,
          [ownerId, idempotencyKey],
        );
        return {...orderView(existing[0]), reused: true, checkout: null, requestId};
      }

      const order = inserted[0];
      const checkout = createTestCheckout({
        orderId: order.id, amountMinor, currency: price.currency, ownerId,
      });

      await tx.query(
        `UPDATE aitab_lite.commerce_orders
            SET provider_order_id = $2, updated_at = now()
          WHERE id = $1`,
        [order.id, checkout.providerOrderId],
      );

      // The notification is registered in the same transaction as the order, so
      // a crash between commit and send leaves a row for the publisher.
      await tx.query(
        `INSERT INTO aitab_lite.outbox (id, topic, payload)
         VALUES ($1,$2,$3)`,
        [randomUUID(), 'order.created', JSON.stringify({orderId: order.id, ownerId, appId})],
      );

      return {
        ...orderView({...order, provider_order_id: checkout.providerOrderId}),
        reused: false,
        checkout,
        requestId,
      };
    });
  });
}

export async function listOrders(env, {ownerId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT * FROM aitab_lite.commerce_orders
        WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [ownerId],
    );
    return {items: rows.map(orderView)};
  });
}

export async function getOrder(env, {ownerId, orderId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      'SELECT * FROM aitab_lite.commerce_orders WHERE id = $1 AND owner_id = $2',
      [orderId, ownerId],
    );
    if (!rows.length) throw notFound();
    const {rows: ledger} = await client.query(
      `SELECT kind, delta_minor, balance_minor, currency, created_at
         FROM aitab_lite.commerce_ledger WHERE order_id = $1
        ORDER BY created_at`,
      [orderId],
    );
    const {rows: entitlements} = await client.query(
      `SELECT feature, kind, quantity, remaining, state, expires_at
         FROM aitab_lite.commerce_entitlements WHERE order_id = $1`,
      [orderId],
    );
    return {
      ...orderView(rows[0]),
      ledger: ledger.map((row) => ({
        kind: row.kind,
        deltaMinor: Number(row.delta_minor),
        balanceMinor: Number(row.balance_minor),
        currency: row.currency,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      entitlements: entitlements.map((row) => ({
        feature: row.feature,
        kind: row.kind,
        quantity: Number(row.quantity),
        remaining: row.remaining === null ? null : Number(row.remaining),
        state: row.state,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      })),
    };
  });
}

export async function listEntitlements(env, {ownerId, appId = ''}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT e.*, o.app_id AS order_app
         FROM aitab_lite.commerce_entitlements e
         JOIN aitab_lite.commerce_orders o ON o.id = e.order_id
        WHERE e.owner_id = $1 AND ($2 = '' OR e.app_id = $2)
        ORDER BY e.created_at DESC`,
      [ownerId, appId],
    );
    return {
      items: rows.map((row) => ({
        entitlementId: row.id,
        appId: row.app_id,
        feature: row.feature,
        kind: row.kind,
        quantity: Number(row.quantity),
        remaining: row.remaining === null ? null : Number(row.remaining),
        state: row.state,
        orderId: row.order_id,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      })),
    };
  });
}

// Grants are derived from the order snapshot, never from the event payload: a
// forged webhook body cannot name a different product.
async function grantEntitlement(tx, {order, currency}) {
  const snap = order.snapshot;
  const expiresAt = snap.entitlementKind === 'period' && snap.periodDays > 0
    ? new Date(Date.now() + snap.periodDays * 86400000)
    : null;
  const quantity = Number(snap.entitlementQuantity) * Number(order.quantity);
  const {rows} = await tx.query(
    `INSERT INTO aitab_lite.commerce_entitlements
       (id, owner_id, app_id, feature, kind, quantity, remaining, order_id, state, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',$9)
     ON CONFLICT (order_id, feature) DO NOTHING
     RETURNING id`,
    [randomUUID(), order.owner_id, order.app_id, snap.entitlementFeature,
      snap.entitlementKind, quantity,
      snap.entitlementKind === 'quota' ? quantity : null,
      order.id, expiresAt],
  );
  return {created: rows.length === 1, feature: snap.entitlementFeature, quantity};
}

// Applies one already-recorded event. Returns the outcome string that is then
// written back onto the event row.
async function applyEvent(tx, {order, currentState, event, provider}) {
  const target = EVENT_STATE[event.type];
  const sequence = Number(event.sequence) || 0;
  const currentSequence = Number(order.event_sequence) || 0;

  if (TERMINAL_STATES.includes(currentState)) return 'terminal';
  if (!canTransition(currentState, target, sequence, currentSequence)) {
    // A late `created` after `paid` lands here. Recorded, not applied.
    return currentState === target ? 'duplicate' : 'stale';
  }

  const {rows: moved} = await tx.query(
    `UPDATE aitab_lite.commerce_orders
        SET state = $2,
            updated_at = now(),
            event_sequence = GREATEST(event_sequence, $3),
            paid_at = CASE WHEN $4::boolean THEN now() ELSE paid_at END,
            refunded_at = CASE WHEN $5::boolean THEN now() ELSE refunded_at END
      WHERE id = $1 AND state = $6
      RETURNING *`,
    [order.id, target, sequence, target === 'paid',
      target === 'refunded' || target === 'chargeback', currentState],
  );
  if (!moved.length) return 'race';

  if (target === 'paid') {
    await postLedger(tx, {
      ownerId: order.owner_id,
      currency: order.currency,
      delta: Number(order.amount_minor),
      kind: 'payment',
      orderId: order.id,
      eventId: event.internalId,
      appId: order.app_id,
      reason: `${order.sku} x${order.quantity}`,
    });
    await grantEntitlement(tx, {order: moved[0], currency: order.currency});
    await tx.query(
      `INSERT INTO aitab_lite.outbox (id, topic, payload) VALUES ($1,'order.paid',$2)`,
      [randomUUID(), JSON.stringify({orderId: order.id, ownerId: order.owner_id, appId: order.app_id})],
    );
    return 'applied';
  }

  if (target === 'refunded' || target === 'chargeback') {
    const kind = target === 'refunded' ? 'refund' : 'chargeback';
    await postLedger(tx, {
      ownerId: order.owner_id,
      currency: order.currency,
      delta: -Number(order.amount_minor),
      kind,
      orderId: order.id,
      eventId: event.internalId,
      appId: order.app_id,
      reason: `冲正 ${order.sku}`,
    });
    // The grant is revoked, not deleted: the row still records what was bought.
    await tx.query(
      `UPDATE aitab_lite.commerce_entitlements SET state = 'revoked'
        WHERE order_id = $1 AND state = 'active'`,
      [order.id],
    );
    await tx.query(
      `INSERT INTO aitab_lite.outbox (id, topic, payload) VALUES ($1,$2,$3)`,
      [randomUUID(), `order.${kind}`, JSON.stringify({orderId: order.id, ownerId: order.owner_id})],
    );
    return 'applied';
  }

  return 'applied';
}

// Webhook entry. Verification happens on the raw bytes before parsing, and the
// event row is inserted before any order logic so a redelivery short-circuits
// on the unique index rather than on application state.
export async function handleWebhook(env, {provider, rawBody, signature, requestId}) {
  const name = assertProvider(provider);
  const secret = webhookSecret(env);
  const verified = verifySignature(secret, rawBody, signature);

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    throw reject(400, '回调格式不正确', 'WEBHOOK_BODY');
  }
  if (!event || typeof event !== 'object' || typeof event.id !== 'string' || typeof event.type !== 'string') {
    throw reject(400, '回调格式不正确', 'WEBHOOK_BODY');
  }

  // An unsigned event is recorded as failed and never touches an order. Keeping
  // the row is what lets an operator see that somebody tried.
  if (!verified) {
    await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
      await client.query(
        `INSERT INTO aitab_lite.commerce_events
           (id, provider, event_id, provider_order_id, type, sequence, payload, signature_ok, outcome)
         VALUES ($1,$2,$3,$4,$5,$6,$7,false,'signature_invalid')
         ON CONFLICT (provider, event_id) DO NOTHING`,
        [randomUUID(), name, event.id, event.orderId || null, event.type,
          Number(event.sequence) || 0, JSON.stringify(event)],
      );
    });
    throw reject(403, '回调签名不正确', 'WEBHOOK_SIGNATURE');
  }

  if (!(event.type in EVENT_STATE)) {
    throw reject(400, '回调事件类型未知', 'WEBHOOK_TYPE');
  }

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const internalId = randomUUID();
      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.commerce_events
           (id, provider, event_id, provider_order_id, type, sequence, payload, signature_ok)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true)
         ON CONFLICT (provider, event_id) DO NOTHING
         RETURNING id`,
        [internalId, name, event.id, event.orderId || null, event.type,
          Number(event.sequence) || 0, JSON.stringify(event)],
      );

      if (!inserted.length) {
        return {outcome: 'duplicate', eventId: event.id, orderId: null, requestId};
      }

      const {rows: orders} = await tx.query(
        `SELECT * FROM aitab_lite.commerce_orders
          WHERE provider = $1 AND provider_order_id = $2 FOR UPDATE`,
        [name, event.orderId || ''],
      );
      if (!orders.length) {
        await tx.query(
          `UPDATE aitab_lite.commerce_events SET processed_at = now(), outcome = 'order_not_found'
            WHERE id = $1`,
          [internalId],
        );
        return {outcome: 'order_not_found', eventId: event.id, orderId: null, requestId};
      }

      const order = orders[0];
      const outcome = await applyEvent(tx, {
        order,
        currentState: order.state,
        event: {type: event.type, sequence: event.sequence, internalId},
        provider: name,
      });

      await tx.query(
        `UPDATE aitab_lite.commerce_events
            SET processed_at = now(), outcome = $2, provider_order_id = $3
          WHERE id = $1`,
        [internalId, outcome, order.provider_order_id],
      );

      return {outcome, eventId: event.id, orderId: order.id, state: outcome === 'applied'
        ? EVENT_STATE[event.type] : order.state, requestId};
    });
  });
}

// Inventory check used by the acceptance run: every account's ledger must add
// up to its last balance, and each currency is balanced on its own.
export async function ledgerIntegrity(env, {ownerId = ''} = {}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `WITH sums AS (
         SELECT owner_id, currency,
                sum(delta_minor) AS total,
                max(balance_minor) AS reported
           FROM aitab_lite.commerce_ledger
          WHERE ($1 = '' OR owner_id = $1)
          GROUP BY owner_id, currency
       ),
       last AS (
         SELECT DISTINCT ON (owner_id, currency) owner_id, currency, balance_minor
           FROM aitab_lite.commerce_ledger
          WHERE ($1 = '' OR owner_id = $1)
          ORDER BY owner_id, currency, created_at DESC, id DESC
       )
       SELECT s.owner_id, s.currency, s.total, l.balance_minor
         FROM sums s JOIN last l USING (owner_id, currency)
        ORDER BY s.owner_id, s.currency`,
      [ownerId],
    );
    const broken = rows.filter((row) => Number(row.total) !== Number(row.balance_minor));
    return {
      currencies: rows.length,
      balanced: broken.length === 0,
      broken: broken.map((row) => ({
        ownerId: row.owner_id, currency: row.currency,
        total: Number(row.total), reported: Number(row.balance_minor),
      })),
    };
  });
}

export {ORDER_RANK};
