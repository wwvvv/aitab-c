// History/recovery points are not part of S4-b. Every entry point reports the
// same explicit state instead of falling back to retired sync or local caches.
import {nativeBridge} from './native-bridge.mjs';

const unavailable = () => Object.assign(
  Error('历史恢复点暂不可用'),
  {status: 501, code: 'DDLI_FEATURE_UNAVAILABLE'},
);

export async function listHistory() { throw unavailable(); }
export async function createHistoryPoint() { throw unavailable(); }
export async function restoreHistoryPoint() { throw unavailable(); }
export async function listLocalHistory() { throw unavailable(); }
export async function restoreLocalHistory() { throw unavailable(); }
export async function deleteLocalHistory() { throw unavailable(); }

export async function historyError(error) {
  try {
    const {al: elementPlus} = await import('/chunks/vendor-element-plus-n6HoeMX0.js');
    const message = error?.code === 'DDLI_FEATURE_UNAVAILABLE' ? '历史恢复点暂不可用' : (error?.message || '历史操作未完成，请保留当前页面后核对');
    await elementPlus.ElMessage.error(message);
  } catch { /* The message surface itself is optional. */ }
}

// Logout and account deletion are identity actions. They no longer flush old
// sync documents or verify local recovery checkpoints first.
export async function logoutWithPendingSaves() { return nativeBridge.logout(); }

export async function deleteAccountWithPendingSaves(identity, currentPassword) {
  if (!identity || !currentPassword) throw Error('请输入当前密码以确认注销');
  return nativeBridge.logout({deletion: {identity, currentPassword}});
}
