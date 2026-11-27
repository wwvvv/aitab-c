// Start 18149 only after resource ownership and PG readiness checks. Per the
// user's choice, start the verified shared PG if stopped; never restart it or
// start/stop the 18148 containers.
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {prepareHistoryStartup} from './read-history-startup.mjs';
import {launchHistoryWeb} from './history-web-launch.mjs';

const root=new URL('../',import.meta.url),cwd=fileURLToPath(root),state=new URL('runtime/history2331/',root);
let composeRequested=false;
try{
 if(process.argv.length!==2)throw Object.assign(Error('HISTORY_ARGUMENT_INVALID'),{code:'HISTORY_ARGUMENT_INVALID'});
 const env=JSON.parse(await readFile(new URL('config.json',state),'utf8'));
 const output=await launchHistoryWeb({env,async preflight(args){
   const ready=await prepareHistoryStartup(args);
   console.log(ready.sharedPgStartRequested?'已请求启动本项目共享数据库并确认就绪。':'本项目共享数据库已运行且检查就绪。');
  },
  async inspectExisting(){
   const result=spawnSync('docker',['inspect','ddlitab-history2331-web'],{cwd,encoding:'utf8',windowsHide:true,timeout:10000});
   if(result.status===0)return JSON.parse(result.stdout)[0];
   if(/No such (?:object|container)/i.test(result.stderr||''))return null;
   throw Object.assign(Error('HISTORY_WEB_INSPECT_FAILED'),{code:'HISTORY_WEB_INSPECT_FAILED'});
  },
  async writeConfig(config){await writeFile(new URL('container.json',state),JSON.stringify(config,null,2),{mode:0o600});},
  async compose(){
   composeRequested=true;
   const result=spawnSync('docker',['compose','-f','source/container/compose.history.yaml','up','-d','--build','--wait'],
    {cwd,encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:16e6});
   if(result.status!==0)throw Object.assign(Error('HISTORY_COMPOSE_START_FAILED'),{code:'HISTORY_COMPOSE_START_FAILED'});
   return result.stdout;
  },
 });
 console.log(output);
}catch(error){
 const code=String(error?.code||'').startsWith('HISTORY_')?error.code:'HISTORY_LAUNCH_CHECK_FAILED';
 if(composeRequested)console.error('18149 网页启动未完成，请检查容器状态；未自动停止或回滚。错误：'+code);
 else console.error('18149 启动前检查未通过，未执行网页启动。错误：'+code+
  (error?.sharedPgStartRequested?'；已请求启动共享数据库，状态请检查，不会自动停止。':''));
 process.exitCode=1;
}
