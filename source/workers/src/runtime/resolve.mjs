// Launch resolution: a pure decision function over facts gathered elsewhere.
//
// No database access here. `collectFacts` in pg/runtime.mjs builds the input and
// `resolveAccess` decides. That split is what lets examples/runtime-resolver-cases.json
// be executed as an acceptance suite without a live row for every branch.
//
// Eleven internal statuses, ten public ones. `capability_missing` is a distinct
// cause (the device is supported but lacks a required capability) that the public
// contract folds into `device_unsupported`, because the only thing the user can
// do about either is use a different device.
//
// `app_suspended` is a platform action, not a property of the build: the release
// may be perfectly valid while a suspension stops every new launch. It outranks
// the library and grant checks because a creator whose app is paused should see
// the pause, not "add this app first".

export const STATUS = {
  SERVICE_UNAVAILABLE: 'service_unavailable',
  SUSPENDED: 'app_suspended',
  NOT_ADDED: 'not_added',
  ACCESS_REQUIRED: 'access_required',
  TRIAL_EXPIRED: 'trial_expired',
  PURCHASE_REQUIRED: 'purchase_required',
  DEVICE_UNSUPPORTED: 'device_unsupported',
  CAPABILITY_MISSING: 'capability_missing',
  CLIENT_NOT_RELEASED: 'client_not_released',
  CLIENT_REQUIRED: 'client_required',
  READY: 'ready',
};

// The nine statuses of ResolveResult in API_SDK.md, in the order they are
// evaluated. An earlier row always wins, so a missing library entry outranks a
// device problem and both outrank a client suggestion.
export const PUBLIC_STATUSES = [
  STATUS.SERVICE_UNAVAILABLE,
  STATUS.SUSPENDED,
  STATUS.NOT_ADDED,
  STATUS.ACCESS_REQUIRED,
  STATUS.TRIAL_EXPIRED,
  STATUS.PURCHASE_REQUIRED,
  STATUS.DEVICE_UNSUPPORTED,
  STATUS.CLIENT_NOT_RELEASED,
  STATUS.CLIENT_REQUIRED,
  STATUS.READY,
];

export const DEVICE_UNSUPPORTED_TEXT = '设备未适配，请用电脑访问';

const reject = (status, message, code) =>
  Object.assign(new Error(message), {status, code});

export const badInput = (message = '请求参数不正确') => reject(400, message, 'BAD_INPUT');

// `facts` fields, all booleans unless noted:
//   dbAvailable             the authority database answered
//   suspended               the platform has paused new launches for this app
//   added                   a user_apps row exists for this account and app
//   visibleToAccount        the app is public, owned by the account, or granted
//   playable                a published release exists with a target for the device
//   grantLive               a live invitation or purchase grant exists
//   trialExpired            a trial grant exists and has expired
//   purchaseRequired        the app has at least one product and no purchase exists
//   deviceSupported         a released target covers the requested device class
//   capabilitiesSatisfied   the device exposes everything the release declares
//   runtimeSupported        the device can run the web runtime in place
//   releasedCompatibleClient  a released client exists for this device class
export function resolveAccess(facts = {}) {
  if (facts.dbAvailable === false) return STATUS.SERVICE_UNAVAILABLE;
  if (facts.suspended === true) return STATUS.SUSPENDED;
  if (!facts.added) return STATUS.NOT_ADDED;
  if (facts.visibleToAccount === false) return STATUS.ACCESS_REQUIRED;
  if (facts.grantLive === false && facts.trialExpired) return STATUS.TRIAL_EXPIRED;
  if (facts.grantLive === false && facts.purchaseRequired) return STATUS.PURCHASE_REQUIRED;
  if (!facts.playable) return STATUS.DEVICE_UNSUPPORTED;
  if (!facts.deviceSupported) return STATUS.DEVICE_UNSUPPORTED;
  if (facts.capabilitiesSatisfied === false) return STATUS.CAPABILITY_MISSING;
  if (facts.runtimeSupported === false) {
    return facts.releasedCompatibleClient ? STATUS.CLIENT_REQUIRED : STATUS.CLIENT_NOT_RELEASED;
  }
  return STATUS.READY;
}

// Public status for one internal status. Only capability_missing is folded.
export function publicStatus(internal) {
  return internal === STATUS.CAPABILITY_MISSING ? STATUS.DEVICE_UNSUPPORTED : internal;
}

// The message shown next to a status. Fixed strings only: the UI carries no
// explanatory prose, so every branch resolves to at most one short sentence.
export function statusMessage(internal) {
  switch (internal) {
    case STATUS.SERVICE_UNAVAILABLE: return '服务暂不可用';
    case STATUS.SUSPENDED: return '应用已暂停';
    case STATUS.DEVICE_UNSUPPORTED:
    case STATUS.CAPABILITY_MISSING: return DEVICE_UNSUPPORTED_TEXT;
    case STATUS.CLIENT_NOT_RELEASED: return '该设备版本尚未发布';
    case STATUS.CLIENT_REQUIRED: return '请使用已发布的客户端打开';
    default: return '';
  }
}

// Which statuses may mint a launch ticket. Only `ready` may: every other answer
// points the user somewhere else, so issuing a ticket would be a way around the
// check that produced that answer.
export function canLaunch(internal) {
  return internal === STATUS.READY;
}
