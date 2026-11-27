// Local-only maintenance. Existing source copies are retained by the migration service.
const inputOrigin = process.env.AITAB_WORKERS_ORIGIN || 'http://127.0.0.1:18187';
const username = process.env.AITAB_ADMIN_USERNAME || 'admin';
const password = process.env.AITAB_ADMIN_PASSWORD || 'admin123';
let cookie = '';
let csrf = '';
let origin;
let result;
let error;

async function request(path, options = {}) {
  return fetch(origin + path, { ...options, redirect: 'error' });
}

async function sessionCsrf() {
  const response = await request('/dtab/auth/session', {
    headers: { Cookie: cookie, 'X-Dtab-Client': 'newtab-v1' },
  });
  if (!response.ok) throw new Error('Unable to read administrator session');
  const data = (await response.json()).data;
  if (typeof data?.csrfToken !== 'string' || !data.csrfToken) throw new Error('Administrator session has no CSRF token');
  return data.csrfToken;
}

try {
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?\/?$/i.test(inputOrigin)) {
    throw new Error('Only a localhost or 127.0.0.1 HTTP origin is allowed');
  }
  origin = new URL(inputOrigin).origin;
  const login = await request('/dtab/auth/login', {
    method: 'POST',
    headers: { Origin: origin, 'X-Dtab-Client': 'newtab-v1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const sessionCookie = login.headers.getSetCookie().find(value => /^ddli_web_token=/.test(value) && !/Max-Age=0(?:;|$)/i.test(value));
  if (sessionCookie) cookie = sessionCookie.split(';', 1)[0];
  if (!login.ok || !cookie) throw new Error('Administrator login failed');
  const loginData = (await login.json()).data;
  if (typeof loginData?.csrfToken === 'string') csrf = loginData.csrfToken;
  if (!csrf) csrf = await sessionCsrf();

  const response = await request('/dtab/admin/files/migrate-to-r2', {
    method: 'POST',
    headers: { Cookie: cookie, Origin: origin, 'X-Dtab-Client': 'newtab-v1', 'X-Dtab-CSRF': csrf },
  });
  if (!response.ok) throw new Error(`Migration request failed (HTTP ${response.status})`);
  const data = (await response.json()).data;
  if (!Number.isSafeInteger(data?.migrated) || data.migrated < 0 || data.originalCopiesRetained !== true) {
    throw new Error('Invalid migration result');
  }
  result = { migrated: data.migrated, originalCopiesRetained: true };
} catch (cause) {
  // Do not expose server responses, network details, credentials or configuration.
  error = cause instanceof Error && /^(Only a localhost|Administrator login failed|Unable to read administrator session|Administrator session has no CSRF token|Migration request failed \(HTTP \d+\)|Invalid migration result)/.test(cause.message)
    ? cause.message : 'Local migration failed';
} finally {
  if (cookie) {
    try {
      if (!csrf) csrf = await sessionCsrf();
      const response = await request('/dtab/auth/logout', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: origin, 'X-Dtab-Client': 'newtab-v1', 'X-Dtab-CSRF': csrf },
      });
      if (!response.ok) throw new Error('Logout failed');
    } catch {
      error = error ? `${error}; logout failed` : 'Logout failed';
    }
  }
}

if (error) {
  console.error(JSON.stringify({ error }));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify(result));
}
