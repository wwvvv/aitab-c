// Platform identity transport for /api/v1.
//
// One module owns the browser side of the identity contract: the {data,error}
// envelope, the X-CSRF-Token header, and the DTO → UI user mapping. The desktop
// keeps calling the account id `userId`; the platform API calls the same value
// `id`, so the mapping happens here and nowhere else.
const PREFIX = '/api/v1';

// Server errors carry {error:{code,message,retryable}, requestId}. Callers branch
// on status; the message is already user-safe, so it is kept as the Error text.
function requestError(payload, status) {
  const detail = payload?.error && typeof payload.error === 'object' ? payload.error : {};
  return Object.assign(
    new Error(typeof detail.message === 'string' && detail.message ? detail.message : '请求失败'),
    {
      status,
      code: typeof detail.code === 'string' ? detail.code : null,
      retryable: detail.retryable === true,
      requestId: typeof payload?.requestId === 'string' ? payload.requestId : null,
    },
  );
}

// The API user DTO is {id,username,nickname,avatar,email,roles}; the desktop
// profile, guard and bridge compare `userId` and read the remaining fields.
export function toUiUser(value) {
  if (!value || typeof value.id !== 'string' || !value.id) throw Error('用户信息不完整');
  return {
    userId: value.id,
    username: typeof value.username === 'string' ? value.username : '',
    nickname: typeof value.nickname === 'string' ? value.nickname : '',
    avatar: typeof value.avatar === 'string' ? value.avatar : '',
    email: typeof value.email === 'string' ? value.email : '',
    roles: Array.isArray(value.roles) ? value.roles.filter(role => typeof role === 'string') : [],
  };
}

function sessionValue(data) {
  if (!data || typeof data.csrfToken !== 'string' || !data.csrfToken) throw Error('会话响应无效');
  return {user: toUiUser(data.user), csrfToken: data.csrfToken};
}

export function createIdentityApi({fetchImpl = globalThis.fetch} = {}) {
  async function request(path, {method = 'GET', csrfToken, body} = {}) {
    const headers = {Accept: 'application/json'};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    const response = await (fetchImpl ?? globalThis.fetch)(PREFIX + path, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      ...(body === undefined ? {} : {body: JSON.stringify(body)}),
    }).catch(error=>{throw Error(error?.message||'网络请求失败',{cause:error});});
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw requestError(payload, response.status);
    if (!payload || typeof payload !== 'object' || !('data' in payload)) {
      throw Object.assign(Error('响应格式不正确'), {status: response.status});
    }
    return payload.data;
  }

  return {
    // A request without a valid session answers 401; the caller decides whether
    // that means "guest" or "session changed".
    async session() {
      return sessionValue(await request('/auth/session'));
    },
    async login(username, password) {
      return sessionValue(await request('/auth/login', {method: 'POST', body: {username, password}}));
    },
    // Registration opens a session server-side, so the returned pair is accepted
    // the same way a login is.
    async register(username, password) {
      return sessionValue(await request('/auth/register', {method: 'POST', body: {username, password}}));
    },
    async logout(csrfToken) {
      const data = await request('/auth/logout', {method: 'POST', csrfToken, body: {}});
      if (data?.ok !== true) throw Error('注销响应无效');
    },
    // The password write replaces the session and revokes the others, so the
    // caller must adopt the new CSRF token.
    async changePassword(csrfToken, {current, next}) {
      const data = await request('/auth/password', {method: 'POST', csrfToken, body: {current, next}});
      if (data?.ok !== true || typeof data.csrfToken !== 'string' || !data.csrfToken) throw Error('改密响应无效');
      return {csrfToken: data.csrfToken};
    },
    async updateProfile(csrfToken, patch) {
      return toUiUser((await request('/me/profile', {method: 'PATCH', csrfToken, body: patch}))?.user);
    },
    async deleteAccount(csrfToken, currentPassword) {
      const data = await request('/me/account', {method: 'DELETE', csrfToken, body: {currentPassword}});
      if (data?.ok !== true) throw Error('注销响应无效');
    },
    // A database outage is a 503 here, never "registration is open".
    async registrationOpen() {
      return (await request('/auth/registration'))?.registrationOpen === true;
    },
  };
}
