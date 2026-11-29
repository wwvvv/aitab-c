import {readFile} from 'node:fs/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

const teamDomain = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.cloudflareaccess\.com$/;
export function checkAccessConfig(config) {
  for (const [scope, entry] of [['default', config], ...Object.entries(config.env ?? {})]) {
    const vars = entry.vars ?? {};
    if (('ACCESS_TEAM_DOMAIN' in vars && vars.ACCESS_TEAM_DOMAIN !== '<ACCESS_TEAM_DOMAIN>' && !teamDomain.test(vars.ACCESS_TEAM_DOMAIN)) ||
        'ACCESS_JWKS_URL' in vars) {
      throw Error(`Unapproved Access trust configuration: ${scope}`);
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = process.argv[2] ?? fileURLToPath(new URL('../source/workers/wrangler.jsonc', import.meta.url));
  checkAccessConfig(JSON.parse(await readFile(config, 'utf8')));
  console.log('Access deployment configuration passed.');
}
