// PG_SMOKE_TOKEN is supplied to this process and the test Worker, never via argv.
import {parseArgs} from 'node:util';
const {values} = parseArgs({options: {url: {type: 'string', default: 'http://127.0.0.1:18287'}}});
const endpoint = new URL('/__diag/pg-smoke', values.url);
if (endpoint.username || endpoint.password || !(endpoint.protocol === 'https:' ||
    (endpoint.protocol === 'http:' && ['127.0.0.1','[::1]','localhost'].includes(endpoint.hostname)))) {
  throw Error('Expected HTTPS or loopback HTTP');
}
const token = process.env.PG_SMOKE_TOKEN;
if (!token || token.length < 16) throw Error('Missing or invalid PG_SMOKE_TOKEN');
try {
  const response = await fetch(endpoint, {method:'POST', headers:{'X-Pg-Smoke-Secret':token},
    redirect:'error', signal:AbortSignal.timeout(30000)});
  if (response.status !== 200 || response.headers.get('cache-control') !== 'no-store' ||
      (await response.json())?.data?.ok !== true) throw Error();
  console.log('PASS: Worker wrote, read, compared and deleted its PostgreSQL test row');
} catch {
  console.error('FAIL: PostgreSQL Worker probe did not pass');
  process.exitCode = 1;
}
