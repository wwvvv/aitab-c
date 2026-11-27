// Account bridge for the native desktop.
//
// S4-b only moves identity onto the platform API. A new platform account must
// not inherit a former local cache, must not auto-upload that cache, and must
// not wait on retired sync/recovery records before login or logout. Personal
// data documents are explicitly unavailable until their own migration batch.
import {createIdentityGuard, identityGuard} from './identity-guard.mjs';
import {createSessionClient} from './session-client.mjs';
import {withLoginTransition, pauseLoginEditing, resumeLoginEditing} from './login-selection.mjs';

const bridgeRoutes = new Set(['/aitab/config', '/aitab/update', '/aitab/notes/sync', '/aitab/notes/push']);
const unavailable = message => Object.assign(
  Error(message || '此功能尚未开放'),
  {status: 501, code: 'DDLI_FEATURE_UNAVAILABLE'},
);
const changed = () => Object.assign(
  Error('账号正在切换，请等待完成后再操作'),
  {status: 409, code: 'DDLI_ACCOUNT_TRANSITION'},
);

export function createNativeBridge({
  client = createSessionClient(),
  clearCache = async () => {},
  rememberUser = () => {},
  guard = createIdentityGuard(),
  transition = task => task(),
} = {}) {
  let tail = Promise.resolve(), epoch = 0, transitioning = false;
  const result = data => ({code: 200, msg: 'ok', data});

  function enqueue(isTransition, task) {
    if (transitioning) return Promise.reject(changed());
    if (isTransition) { epoch++; transitioning = true; }
    const expected = epoch, check = () => { if (expected !== epoch) throw changed(); };
    const operation = tail
      .then(() => { check(); return task(check); })
      .finally(() => { if (isTransition && expected === epoch) transitioning = false; });
    tail = operation.catch(() => {});
    return operation;
  }

  function nativeUser(user) {
    if (!user?.userId) throw Error('登录状态响应不完整');
    // The native UI compares `_id` and displays nickname with a username
    // fallback. Async timestamps are informational; the server owns revisions.
    const {itabAsyncTime, ...current} = user;
    return {
      ...current,
      _id: user.userId,
      username: user.username,
      nickname: user.nickname || user.username,
      aitabAsyncTime: {},
    };
  }

  async function authenticate(path, input, check) {
    let user = null;
    try {
      // Registration already opens a session; a second login would leave an
      // orphaned server session behind.
      user = path === '/user/register'
        ? await client.register(input.username, input.password)
        : await client.login(input.username, input.password);
      check();
      guard.bind(user);
      await clearCache();
      rememberUser(user);
      return {...result(nativeUser(user)), token: 'aitab-session'};
    } catch (error) {
      if (user) {
        try { await client.logout(); } catch { /* Best effort: the old cache stays. */ }
        guard.bind(null);
      }
      throw error;
    }
  }

  async function execute(path, input, check) {
    if (path === '/user/login' || path === '/user/register') {
      return transition(async () => {
        pauseLoginEditing();
        try { return await authenticate(path, input, check); }
        finally { resumeLoginEditing(); }
      });
    }
    const user = await client.refresh();
    check();
    guard.check(user);
    if (!user) throw Object.assign(Error('请先登录'), {status: 401});
    if (path === '/user/info') return result(nativeUser(user));
    if (path === '/user/update' && Object.keys(input).every(key => key.startsWith('aitabAsyncTime.'))) {
      return result({});
    }
    if (path === '/user/update') throw unavailable();
    throw unavailable();
  }

  return {
    handles: path => path.startsWith('/user/') || bridgeRoutes.has(path),
    request(path, input = {}) {
      if (bridgeRoutes.has(path)) return Promise.reject(unavailable('个人数据同步尚未开放'));
      return enqueue(path === '/user/login' || path === '/user/register', check => execute(path, input, check));
    },
    // Background sync is not migrated: do not poll, do not touch retired routes.
    syncCheck() { return Promise.resolve(); },
    logout({deletion} = {}) {
      return enqueue(true, () => transition(async () => {
        pauseLoginEditing();
        try {
          const user = await client.refresh();
          if (deletion) {
            if (!user || deletion.identity !== user.userId) throw changed();
            await client.deleteAccount(deletion.currentPassword);
          } else {
            // An old tab must not revoke a different account's new session.
            if (user && guard.identity && user.userId !== guard.identity) throw changed();
            await client.logout();
          }
          guard.bind(null);
          await clearCache();
        } finally { resumeLoginEditing(); }
      }));
    },
    component() { return Promise.reject(unavailable('原生组件尚未开放')); },
    previewDesktop() { return Promise.reject(unavailable('桌面同步尚未开放')); },
    resetDesktop() { return Promise.reject(unavailable('桌面同步尚未开放')); },
    history() { return Promise.reject(unavailable('历史恢复点尚未开放')); },
    refreshAfterHistory() { return Promise.reject(unavailable('历史恢复点尚未开放')); },
    restoreLocal() { return Promise.reject(unavailable('本机恢复点尚未开放')); },
  };
}

export const nativeBridge = createNativeBridge({
  guard: identityGuard,
  transition: withLoginTransition,
  rememberUser: user => localStorage.setItem('ddli2331-cache-owner', user.userId),
  clearCache: async () => {
    const {clearPersonalCache} = await import('./personal-cache.mjs');
    const {default: database} = await import('/chunks/indexdb-WNwWzq2q.js');
    const {appStoreNotes: notesTable} = await import('/chunks/indexdbAppStore-DQsLbYMY.js');
    await clearPersonalCache({storage: localStorage, database, notesTable});
  },
});
