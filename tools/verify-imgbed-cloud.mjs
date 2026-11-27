import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const credentialsPath = fileURLToPath(new URL('../runtime/imgbed-cloud/credentials.json', import.meta.url));
const expectedOrigin = 'https://cloud.aitab.de';
const permissions = ['upload', 'list', 'delete'];
const checks = {};
let stage = 'credentials';

function requireCheck(condition) {
  if (!condition) throw new Error('check failed');
}

async function request(path, options = {}) {
  return fetch(`${expectedOrigin}${path}`, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
}

async function json(response, status = 200) {
  requireCheck(response.status === status);
  return response.json();
}

function uploadForm(filename) {
  const form = new FormData();
  form.append('file', new Blob(['ImgBed smoke probe'], { type: 'text/plain' }), filename);
  return form;
}

async function emptyProbeDirectory(cookie, directory) {
  const response = await request(`/api/manage/list?recursive=true&count=10&dir=${encodeURIComponent(directory)}`, {
    headers: { Cookie: cookie },
  });
  const result = await json(response);
  requireCheck(Array.isArray(result.files) && result.files.length === 0 && result.totalCount === 0);
}

try {
  const credentials = JSON.parse(await readFile(credentialsPath, 'utf8'));
  requireCheck(credentials.origin === expectedOrigin);
  for (const key of ['username', 'password', 'authCode']) {
    requireCheck(typeof credentials[key] === 'string' && credentials[key].trim().length > 0);
  }
  requireCheck(credentials.apiToken === undefined || (typeof credentials.apiToken === 'string' && credentials.apiToken.length > 0));

  stage = 'public_ui';
  const ui = await request('/');
  requireCheck(ui.status === 302 && ui.headers.get('location') === '/dashboard');
  checks.publicUi = 'ok';

  stage = 'anonymous_session';
  const anonymousSession = await json(await request('/api/auth/sessionCheck'));
  requireCheck(anonymousSession.valid === false && anonymousSession.adminRequired === true && anonymousSession.userRequired === true);
  checks.authenticationRequired = 'ok';

  stage = 'anonymous_management';
  requireCheck((await request('/api/manage/list')).status === 401);
  requireCheck((await request('/api/manage/apiTokens')).status === 401);
  checks.anonymousManagementDenied = 'ok';

  stage = 'anonymous_upload';
  requireCheck((await request('/upload?autoRetry=false', { method: 'POST', body: uploadForm('anonymous.txt') })).status === 401);
  checks.anonymousUploadDenied = 'ok';

  stage = 'wrong_admin';
  for (const body of [
    { username: `${credentials.username}-invalid`, password: credentials.password },
    { username: credentials.username, password: `${credentials.password}-invalid` },
  ]) {
    const response = await request('/api/auth/adminLogin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    requireCheck(response.status === 401 && !response.headers.has('set-cookie'));
  }
  checks.wrongAdminDenied = 'ok';

  stage = 'admin_login';
  const login = await request('/api/auth/adminLogin', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: credentials.username, password: credentials.password }),
  });
  requireCheck((await json(login)).success === true);
  const setCookie = login.headers.get('set-cookie') || '';
  requireCheck(/^admin_session=[^;\s]+(?:;|$)/i.test(setCookie));
  requireCheck(/(?:^|;)\s*HttpOnly(?:;|$)/i.test(setCookie) && /(?:^|;)\s*Secure(?:;|$)/i.test(setCookie));
  const cookie = setCookie.split(';', 1)[0];
  const session = await json(await request('/api/auth/sessionCheck', { headers: { Cookie: cookie } }));
  requireCheck(session.valid === true && session.authType === 'admin' && session.adminRequired === true && session.userRequired === true);
  checks.adminSession = 'ok';

  stage = 'admin_list';
  const adminList = await json(await request('/api/manage/list?count=1', { headers: { Cookie: cookie } }));
  requireCheck(Array.isArray(adminList.files) && Number.isInteger(adminList.totalCount));
  checks.adminList = 'ok';

  stage = 'channels';
  const configuredChannels = await json(await request('/api/channels', { headers: { Cookie: cookie } }));
  requireCheck(configuredChannels.telegram.some(channel => channel.name === 'tg01'));
  requireCheck(configuredChannels.cfr2.length === 0);

  stage = 'shared_auth_disabled';
  requireCheck((await request('/api/channels', { headers: { authCode: credentials.authCode } })).status === 401);
  for (const path of ['/api/auth/login', '/api/public/list', '/random', '/dav']) {
    requireCheck((await request(path)).status === 404);
  }
  requireCheck((await request('/file/probe.png', { headers: { authCode: credentials.authCode, Referer: expectedOrigin } })).status === 401);
  checks.sharedAuthAndPublicFeaturesDisabled = 'ok';
  checks.telegramConfiguredWithoutR2 = 'ok';

  stage = 'api_token';
  let token = credentials.apiToken;
  if (token === undefined) {
    const response = await request('/api/manage/apiTokens', {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'AiTab', owner: credentials.username, permissions, expiresAt: null, autoDelete: false }),
    });
    const created = await json(response);
    requireCheck(typeof created.token === 'string' && created.token.length > 0);
    token = created.token;
    credentials.apiToken = token;
    await writeFile(credentialsPath, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });
    requireCheck(created.name === 'AiTab' && created.expiresAt === null && created.autoDelete === false);
    requireCheck(Array.isArray(created.permissions) && created.permissions.length === permissions.length && permissions.every(p => created.permissions.includes(p)));
  }
  const tokenList = await json(await request('/api/manage/apiTokens', { headers: { Cookie: cookie } }));
  requireCheck(Array.isArray(tokenList.tokens));
  const matches = tokenList.tokens.filter(item => item.token === `${token.slice(0, 15)}...`);
  requireCheck(matches.length === 1 && matches[0].name === 'AiTab' && matches[0].expiresAt === null && matches[0].autoDelete === false);
  requireCheck(Array.isArray(matches[0].permissions) && matches[0].permissions.length === permissions.length && permissions.every(p => matches[0].permissions.includes(p)));
  checks.apiTokenConfigured = 'ok';

  stage = 'api_token_list';
  const tokenListResponse = await json(await request('/api/manage/list?count=1', { headers: { Authorization: `Bearer ${token}` } }));
  requireCheck(Array.isArray(tokenListResponse.files) && Number.isInteger(tokenListResponse.totalCount));
  requireCheck((await request('/api/manage/apiTokens', { headers: { Authorization: `Bearer ${token}` } })).status === 401);
  requireCheck((await request('/api/manage/list', { headers: { Authorization: `Bearer invalid-${randomBytes(24).toString('hex')}` } })).status === 401);
  requireCheck((await request('/api/manage/list')).status === 401);
  checks.apiTokenList = 'ok';
  checks.missingInvalidTokenDenied = 'ok';
  checks.apiTokenManageDenied = 'ok';

  stage = 'invalid_channel_no_fallback';
  const directory = `aitab-smoke-${randomBytes(16).toString('hex')}`;
  await emptyProbeDirectory(cookie, directory);
  const upload = await request(`/upload?uploadChannel=telegram&channelName=${directory}&autoRetry=true&uploadFolder=${directory}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: uploadForm('probe.txt'),
  });
  requireCheck(upload.status === 400 && (await upload.text()) === 'Invalid upload channel');
  await emptyProbeDirectory(cookie, directory);
  checks.invalidChannelCannotFallBack = 'ok';
  const missingFile = await request(`/file/${directory}.png`, { headers: { Authorization: `Bearer ${token}` } });
  requireCheck(missingFile.status === 404 && missingFile.headers.get('cache-control') === 'private, no-store');
  checks.authenticatedFilesNotPubliclyCached = 'ok';
  requireCheck((await request('/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } })).status === 200);

  console.log(JSON.stringify({ ok: true, checks }));
} catch {
  console.log(JSON.stringify({ ok: false, stage, checks }));
  process.exitCode = 1;
}
