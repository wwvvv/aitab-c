// Browser identity + session boundary for the platform API (/api/v1).
//
// Personal data documents (desktop, notes, history, components) are not migrated
// yet. Their methods stay on the client so existing callers fail explicitly with
// DDLI_FEATURE_UNAVAILABLE instead of silently dropping work or reaching a
// retired /dtab route.
import {createIdentityApi} from './identity-api.mjs';

const featureUnavailable = () => Object.assign(
  Error('个人数据功能尚未开放'),
  {status: 501, code: 'DDLI_FEATURE_UNAVAILABLE'},
);

export function createSessionClient({fetchImpl = globalThis.fetch, onInvalidated = () => {}} = {}) {
  let session = null, generation = 0;
  const identityApi = createIdentityApi({fetchImpl});

  function invalidate() { session = null; generation++; onInvalidated(); }

  function acceptSession(value) {
    if (!value?.user?.userId || typeof value.csrfToken !== 'string' || !value.csrfToken) throw Error('Invalid session response');
    // A different account must invalidate requests queued for the previous one.
    if (session?.user.userId !== value.user.userId) generation++;
    session = value;
    return structuredClone(value.user);
  }

  return {
    // Registration opens a session server-side too, so the account is adopted
    // here; callers must not follow it with a second login.
    async register(username, password) {
      invalidate();
      const epoch = generation;
      const value = await identityApi.register(username, password);
      if (epoch !== generation) throw Error('Session changed during registration');
      return acceptSession(value);
    },
    async login(username, password) {
      invalidate();
      const epoch = generation;
      const value = await identityApi.login(username, password);
      if (epoch !== generation) throw Error('Session changed during login');
      return acceptSession(value);
    },
    async refresh() {
      const epoch = generation;
      try {
        const value = await identityApi.session();
        if (epoch !== generation) throw Error('Session changed');
        return acceptSession(value);
      } catch (error) {
        if (error.status === 401) {
          if (epoch === generation) invalidate();
          return null;
        }
        throw error;
      }
    },
    async logout() {
      try {
        // A page that lost its in-memory session still asks the server to revoke
        // the cookie; a rejected or missing session leaves nothing to revoke.
        if (session?.csrfToken) await identityApi.logout(session.csrfToken);
        else await identityApi.logout().catch(error => { if (![401, 403].includes(error.status)) throw error; });
      } finally { invalidate(); }
    },
    async deleteAccount(currentPassword) {
      if (!session?.csrfToken) throw Object.assign(Error('请先登录'), {status: 401});
      try { await identityApi.deleteAccount(session.csrfToken, currentPassword); }
      catch (error) {
        const code = {400: 'DDLI_DELETE_PASSWORD', 401: 'DDLI_DELETE_PASSWORD', 403: 'DDLI_DELETE_FORBIDDEN', 409: 'DDLI_DELETE_FILES'}[error?.status];
        if (code) throw Object.assign(error, {code});
        throw error;
      }
      invalidate();
    },
    // Desktop layout synchronization is migrated independently of personal data.
    async sync(mode, input) {
      if(mode!=='pull'&&mode!=='push')throw featureUnavailable();
      if (!session?.csrfToken) throw Object.assign(Error('请先登录'), {status: 401});
      const method=mode==='push'?'POST':'GET',path=mode==='push'?'/api/v1/sync/push':'/api/v1/sync/pull';
      const headers={Accept:'application/json'};
      if(mode==='push'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=session.csrfToken;}
      const response=await fetchImpl(path,{method,credentials:'same-origin',redirect:'error',cache:'no-store',headers,...(mode==='push'?{body:JSON.stringify(input)}:{})});
      let body;try{body=await response.json();}catch{throw Error('同步响应无效');}
      if(!response.ok)throw Object.assign(Error(body?.error?.message||'桌面同步失败'),{status:response.status,code:body?.error?.code});
      return body.data;
    },
    async desktop() { throw featureUnavailable(); },
    async read() { throw featureUnavailable(); },
    async write() { throw featureUnavailable(); },
    async resetDesktop() { throw featureUnavailable(); },
    async history() { throw featureUnavailable(); },
    async notes() { throw featureUnavailable(); },
    async component() { throw featureUnavailable(); },
    get user() { return session ? structuredClone(session.user) : null; },
  };
}
