// Start the existing two-container Docker Desktop reader preview.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('../',import.meta.url));
if(process.argv.length!==2)throw Error('Usage: node tools/start-reader-preview.mjs');
const args=['compose','-f','source/container/compose.reader.yaml','up','-d','--no-build','--wait'];
const r=spawnSync('docker',args,{cwd,encoding:'utf8',timeout:120000,windowsHide:true,maxBuffer:10000});
if(r.status!==0){console.error(r.stderr?.slice(-2000)||'Docker Desktop is unavailable');process.exitCode=1;}
else console.log(JSON.stringify({ready:true,mode:'Docker Desktop Compose',url:'http://127.0.0.1:18139/',containers:['ddlitab-reader-db','ddlitab-reader-web']}));
