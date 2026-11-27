// 18149 launcher orchestration. The caller supplies the actual file/docker I/O.
// Preflight and ownership checks must succeed before config or containers change.
import assert from 'node:assert/strict';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';

export async function launchHistoryWeb({env,preflight,inspectExisting,writeConfig,compose}){
 for(const fn of [preflight,inspectExisting,writeConfig,compose])assert.equal(typeof fn,'function');
 const checked=buildConfig(env);
 assert.equal(checked.origin,'http://127.0.0.1:18149');
 assert.match(checked.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
 assert.equal(checked.poolOptions.host,'127.0.0.1');assert.equal(checked.poolOptions.port,15439);
 assert.equal(checked.poolOptions.user,'ddlitab_runtime');assert.equal(checked.container,false);
 const existing=await inspectExisting();
 if(existing){
  assert.equal(existing.Config?.Labels?.project,'ddlitab-history2331');
  assert.equal(existing.Config?.Labels?.['com.docker.compose.project'],'ddlitabhistory2331');
 }
 await preflight({env});
 const url=new URL(env.DDLI_LITE_DATABASE_URL);url.hostname='ddlitab-db';url.port='5432';
 const container={...env,DDLI_LITE_DATABASE_URL:url.href,DDLI_LITE_CONTAINER:'history'};buildConfig(container);
 await writeConfig(container);
 return await compose();
}
