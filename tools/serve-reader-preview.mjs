// Serve the dedicated local reader preview. Does not migrate or touch other services.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRuntime} from '../source/webos/ddli-lite/src/runtime.mjs';
import {loadItab2331Defaults} from '../source/webos/ddli-lite/src/itab-2331-defaults.mjs';
import {loadItab2331} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {startLocalServer} from '../source/webos/ddli-lite/src/local-server.mjs';
const root=new URL('../',import.meta.url),config=JSON.parse(await readFile(new URL('runtime/reader-preview/config.json',root),'utf8'));
if(config.DDLI_LITE_MODE!=='local'||config.DDLI_LITE_ORIGIN!=='http://127.0.0.1:18139'||new URL(config.DDLI_LITE_DATABASE_URL).pathname!=='/ddli_lite_reader_preview')throw Error('Unexpected reader preview target');
const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8')),directory=fileURLToPath(new URL('source/vendor/itab-2.3.31',root));
const initialDesktop=await loadItab2331Defaults(directory),nativeHandler=await loadItab2331({directory,inventory,origin:config.DDLI_LITE_ORIGIN});
let runtime,server;
try{
 runtime=await createRuntime({env:config,initialDesktop,notesV2:true,historyRestore:true});
 server=await startLocalServer({runtime,nativeHandler,port:18139});
 console.log(JSON.stringify({ready:true,url:server.url,reader:server.url+'/app.html?component=reader'}));
 let stopping;const stop=()=>stopping||=(async()=>{await server.close();await runtime.close();})();process.once('SIGINT',stop);process.once('SIGTERM',stop);
}catch(error){if(server)await server.close();if(runtime)await runtime.close();console.error('Reader preview failed:',error.code||error.message);process.exitCode=1;}
