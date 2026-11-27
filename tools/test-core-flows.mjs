import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Existing isolated tests only: no deployment, migration or external services.
const root=fileURLToPath(new URL('../',import.meta.url));
const tests=[
 'itab-2331.test.mjs',
 'itab-2331-account.test.mjs',
 'itab-2331-components.test.mjs',
 'itab-2331-panels.test.mjs',
 'itab-2331-viewport.test.mjs',
 'desktop-navigation.test.mjs',
 'itab-2331-todo.test.mjs',
 'itab-2331-sync.test.mjs',
 'cloud-sync-conflict.test.mjs',
 'todo-immediate-checkpoint.test.mjs',
 'save-scheduler.test.mjs',
 'sync-status.test.mjs',
 'sync-snapshot-change.test.mjs',
 'sync-merge.test.mjs',
 'login-choice.test.mjs',
 'login-choice-bridge.test.mjs',
 'login-choice-identity.test.mjs',
 'native-bridge.test.mjs',
 'api-client.test.mjs',
 'session-client.test.mjs',
 'app-center-login.test.mjs',
 'notes-v2-browser.test.mjs',
].map(name=>'source/webos/ddli-lite/tests/'+name);
const result=spawnSync(process.execPath,['--test',...tests],{cwd:root,stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
