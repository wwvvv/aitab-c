import {loadAdminAssets} from '../webos/ddli-lite/src/admin-assets.mjs';
import {readFile} from 'node:fs/promises';
import {createRuntime} from '../webos/ddli-lite/src/runtime.mjs';
import {createBackupArchive} from '../webos/ddli-lite/src/admin-backups.mjs';
import {iconPrefix,loadIconMirror} from '../webos/ddli-lite/src/itab-icons.mjs';
import {loadItab2331Defaults} from '../webos/ddli-lite/src/itab-2331-defaults.mjs';
import {loadItab2331} from '../webos/ddli-lite/src/itab-2331.mjs';
import {startLocalServer} from '../webos/ddli-lite/src/local-server.mjs';
const config=JSON.parse(await readFile('/run/ddlitab/config.json','utf8'));
const historyInstance=config.DDLI_LITE_CONTAINER==='history';
if(!['1','history'].includes(config.DDLI_LITE_CONTAINER))throw Error('Explicit container config required');
const inventory=JSON.parse(await readFile('/run/ddlitab/original-inventory.json','utf8'));
const initialDesktop=await loadItab2331Defaults('/app/vendor/itab-2.3.31');
let runtime,server;
try{
 const icons=historyInstance?await loadIconMirror('/run/ddlitab/icons',config.DDLI_LITE_ORIGIN):null;
 const itabHandler=await loadItab2331({directory:'/app/vendor/itab-2.3.31',inventory,origin:config.DDLI_LITE_ORIGIN,icons});
 const adminHandler=await loadAdminAssets('/run/ddlitab/admin',config.DDLI_LITE_ORIGIN);
 const nativeHandler=request=>{const path=new URL(request.url).pathname;if(icons&&path.startsWith(iconPrefix))return icons.handle(request);return path==='/admin'||path.startsWith('/admin/')?adminHandler(request):itabHandler(request);};
 const backups=historyInstance?createBackupArchive({scheduled:'/run/ddlitab/backups/scheduled',manual:'/run/ddlitab/backups/manual'}):null;
 runtime=await createRuntime({env:config,initialDesktop,cookieName:historyInstance?'ddlihistory2331_session':'ddlitab2331_session',notesV2:true,historyRestore:historyInstance,backups,icons});
 server=await startLocalServer({runtime,nativeHandler,host:'0.0.0.0',port:historyInstance?18149:18148});
 console.log('DDLI Tab local container ready');
 let stopping;const stop=()=>stopping||=(async()=>{await server.close();await runtime.close();})();
 process.once('SIGTERM',()=>stop());process.once('SIGINT',()=>stop());
}catch(error){if(server)await server.close();if(runtime)await runtime.close();console.error(error.code||error.message);process.exitCode=1;}

