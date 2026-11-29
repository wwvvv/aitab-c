import {spawn, spawnSync} from 'node:child_process';

const start = (file, args = []) => [process.execPath, [`tools/local-preview/${file}.mjs`, ...args]];
for (const spec of [start('workers', ['prepare']), start('seed')]) {
  const {status, error} = spawnSync(...spec, {stdio: 'inherit'});
  if (error) throw error;
  if (status !== 0) process.exit(status || 1);
}
const children = [start('workers'), [process.execPath,['tools/serve-open-review-local.mjs','--docker-preview']]].map(spec => spawn(...spec, {stdio:'inherit',env:{...process.env,NODE_EXTRA_CA_CERTS:'/work/runtime/local-preview/open-tls/cert.pem'}}));
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
for (const child of children) child.once('exit', code => {
  if (!stopping) { process.exitCode = code || 1; stop(); }
});
