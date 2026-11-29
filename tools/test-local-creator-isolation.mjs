import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';

const desktop = 'http://localhost:19442';
const creator = 'preview_creator';
const sessionPath = '/api/v1/auth/session';
const loginPath = '/api/v1/auth/login';
const cookieName = 'aitab_session';

// A single request with no automatic redirects or ambient browser credentials.
function get(port, host, path, cookie) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: '127.0.0.1', port, path, method: 'GET',
      headers: { Host: `${host}:${port}`, Cookie: cookie },
      signal: AbortSignal.timeout(5_000),
    }, async response => {
      try {
        if (path === sessionPath && response.statusCode === 200) {
          response.setEncoding('utf8');
          let body = '';
          for await (const chunk of response) body += chunk;
          resolve({ status: response.statusCode, user: JSON.parse(body).data?.user?.username });
        } else {
          response.resume();
          resolve({ status: response.statusCode });
        }
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end();
  });
}

async function verify() {
  const { PREVIEW_CREATOR_PASSWORD: password } = parseEnv(await readFile(
    new URL('../runtime/local-preview/.env.local', import.meta.url), 'utf8',
  ));
  if (!password) throw Error();
  const require = createRequire(new URL('../source/admin/package.json', import.meta.url));
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(`${desktop}/?login=creator`);
    await page.getByLabel('用户名', { exact: true }).fill(creator);
    await page.getByLabel('密码', { exact: true }).fill(password);
    const [login] = await Promise.all([
      page.waitForResponse(response => response.url() === desktop + loginPath && response.request().method() === 'POST'),
      page.getByText('立即登录', { exact: true }).click(),
    ]);
    if (!login.ok()) throw Error();
    await page.waitForURL(url => url.origin === desktop && url.pathname.startsWith('/creator/'));
    const session = (await context.cookies(desktop)).find(cookie => cookie.name === cookieName);
    if (!session?.value || !session.httpOnly) throw Error();
    const cookie = `${cookieName}=${session.value}`;
    const own = await get(19442, 'localhost', sessionPath, cookie);
    console.log(own.status);
    const dashboard = await get(19444, 'open.localhost', '/dashboard/', cookie);
    console.log(dashboard.status);
    const admin = await get(19444, 'open.localhost', '/open/api/v1/session', cookie);
    console.log(admin.status);
    if (own.status !== 200 || own.user !== creator || dashboard.status !== 403 || admin.status !== 403) throw Error();
  } finally {
    await browser.close();
  }
}

// Browser errors may contain selector arguments or network details.
// Suppress them and use the exit code to report any failed precondition.
try { await verify(); }
catch { process.exitCode = 1; }
