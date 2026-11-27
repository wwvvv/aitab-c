import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRuntime} from '../source/webos/ddli-lite/src/runtime.mjs';
import {loadItab2331Defaults} from '../source/webos/ddli-lite/src/itab-2331-defaults.mjs';
import {loadItab2331} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {startLocalServer} from '../source/webos/ddli-lite/src/local-server.mjs';
const root=new URL('../',import.meta.url);
const config=JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8'));
if(!/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/.test(new URL(config.DDLI_LITE_DATABASE_URL).pathname.slice(1))||config.DDLI_LITE_ORIGIN!=="http://127.0.0.1:18149")throw Error("Wrong isolated instance");
const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8'));
const initialDesktop=await loadItab2331Defaults(fileURLToPath(new URL('source/vendor/itab-2.3.31',root)));
const nativeHandler=await loadItab2331({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory,origin:config.DDLI_LITE_ORIGIN});
let runtime,server;
try{
 runtime=await createRuntime({env:config,initialDesktop,cookieName:"ddlihistory2331_session",notesV2:true,historyRestore:true});
 server=await startLocalServer({runtime,nativeHandler,port:Number(new URL(config.DDLI_LITE_ORIGIN).port)});
 console.log('Local integration server: '+server.url+' (not yet accepted)');
 let stopping;const stop=()=>stopping||=(async()=>{await server.close();await runtime.close();})();
 process.once('SIGINT',()=>stop());process.once('SIGTERM',()=>stop());
}catch(error){if(server)await server.close();if(runtime)await runtime.close();console.error('Local startup failed:',error.code||error.message);process.exitCode=1;}

