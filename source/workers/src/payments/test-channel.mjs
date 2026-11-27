// Payment adapters and the commercial gate.
//
// Only the test channel exists. The gate object is the single place that says
// which real-money capabilities are open, and it is a constant: nothing in the
// request path can flip it, and every adapter below refuses when the gate it
// needs is closed. That is what "商业门禁在批准前关闭" means in code rather
// than in a checklist.
//
// Webhook signatures cover the raw body bytes. A JSON re-serialisation that
// sorts keys or drops whitespace produces a different digest, so the handler
// must verify before parsing and pass the original string along.
import {createHash, createHmac, timingSafeEqual} from 'node:crypto';

export const COMMERCIAL_GATE = Object.freeze({
  realProvider: false,
  realModels: false,
  withdrawal: false,
});

export const PROVIDERS = Object.freeze(['test']);

export const TEST_PROVIDER = 'test';

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});

// Signature over the exact bytes the provider sent, hex, prefixed `sha256=`
// the way most gateways do it.
export function signBody(secret, rawBody) {
  if (typeof secret !== 'string' || secret.length < 16) {
    throw reject(500, '回调密钥未配置', 'WEBHOOK_SECRET');
  }
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

export function verifySignature(secret, rawBody, header) {
  if (typeof secret !== 'string' || secret.length < 16) return false;
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  // Length check first: timingSafeEqual throws on mismatched lengths, and the
  // throw itself would leak the length.
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

// Order of states. A webhook whose state ranks at or below the current one is
// stale: redelivered, late, or out of order. It is recorded and ignored, never
// replayed onto the order.
export const ORDER_RANK = Object.freeze({
  created: 0,
  pending: 1,
  paid: 2,
  refunded: 3,
  chargeback: 4,
});

// Terminal states that do not participate in the ranking: they may only be
// entered from an unpaid order, and once entered nothing moves the order again.
export const TERMINAL_STATES = Object.freeze(['cancelled', 'failed']);

export const EVENT_STATE = Object.freeze({
  'order.created': 'created',
  'order.pending': 'pending',
  'order.paid': 'paid',
  'order.refunded': 'refunded',
  'order.chargeback': 'chargeback',
  'order.cancelled': 'cancelled',
  'order.failed': 'failed',
});

// May `from` move to `to`? A paid order cannot be re-paid, and no event may
// resurrect a cancelled one.
export function canTransition(from, to, sequence, currentSequence) {
  if (TERMINAL_STATES.includes(from)) return false;
  if (TERMINAL_STATES.includes(to)) {
    // Cancellation only makes sense before money moved.
    return ORDER_RANK[from] !== undefined && ORDER_RANK[from] < ORDER_RANK.paid;
  }
  if (!(to in ORDER_RANK) || !(from in ORDER_RANK)) return false;
  if (ORDER_RANK[to] <= ORDER_RANK[from]) return false;
  // The provider's own ordering wins when both are present.
  if (currentSequence > 0 && sequence > 0 && sequence <= currentSequence) return false;
  return true;
}

export function assertProvider(name) {
  if (!PROVIDERS.includes(name)) {
    throw reject(404, '支付通道不存在', 'PROVIDER_UNKNOWN');
  }
  return name;
}

// The test channel never contacts a network. It hands back a URL the client
// follows and an order id the harness uses to emit events.
export function createTestCheckout({orderId, amountMinor, currency, ownerId}) {
  if (COMMERCIAL_GATE.realProvider) {
    throw reject(500, '真实通道未实现', 'PROVIDER_NOT_IMPLEMENTED');
  }
  const providerOrderId = `test_${createHash('sha256').update(`${orderId}:${ownerId}`).digest('hex').slice(0, 24)}`;
  return {
    provider: TEST_PROVIDER,
    providerOrderId,
    // Never a real gateway. The harness posts events to the webhook path itself.
    redirectUrl: `aitab-testpay://checkout?order=${providerOrderId}&amount=${amountMinor}&currency=${currency}`,
    mode: 'test',
  };
}

// Builds the event body the harness signs and posts, so the test exercises the
// same bytes the handler verifies.
export function buildTestEvent({eventId, type, providerOrderId, sequence, data = {}}) {
  if (!(type in EVENT_STATE)) throw reject(400, '事件类型未知', 'EVENT_TYPE');
  return JSON.stringify({
    id: eventId,
    type,
    orderId: providerOrderId,
    sequence,
    data,
  });
}

export function webhookSecret(env) {
  const secret = env?.PAYMENT_TEST_SECRET;
  if (typeof secret !== 'string' || secret.length < 16) {
    throw reject(503, '回调密钥未配置', 'WEBHOOK_SECRET');
  }
  return secret;
}
