import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {buildZip} from './p8-package.mjs';
import {inspectPackage,assertInspectable} from '../source/workers/src/packages/inspect.mjs';

export async function buildCreatorGuide(root,output){
 const source=await readFile(path.join(root,'docs/platform-plan-v3/CREATOR_PUBLISHING.md'),'utf8');
 const version=source.match(/^# CREATOR_PUBLISHING (v\d+\.\d+)/)?.[1];if(!version)throw Error('Missing creator specification version');
 const replacement=source.match(/^4\. 替换对照：\r?\n([\s\S]*?)^6\. 收尾：/m)?.[1];if(!replacement)throw Error('Missing creator portability rules');
 const guide=`# AiTab 包规范 ${version}

把 aitab.manifest.json 和唯一的 HTML 入口直接放在 zip 根目录。使用相对路径加载包内的脚本、样式、图片和字体。不要使用内联 JavaScript、网络服务或浏览器存储。所有平台能力从 window.aitab 获取。

从 examples/counter 开始，按后台应用填写 manifest 的 appId、name、kind 和 version。devices 指定各设备的窗口模式，permissions 留空。打包后运行 node aitab-check.mjs 应用.zip，通过后上传候选版本。

启动时等待 aitab.ready，再核对 sdkVersion 和所需方法。用 miniTool.getStorage/setStorage 存取 JSON 字符串。方法缺失或调用失败时保留可用的界面，不把服务错误当空数据，不自动重放写操作。其他能力参见 examples/services.js，完整字段见 sdk.d.ts。

迁移已有网页包：
${replacement.trim()}`;
 const manifest=JSON.stringify({schemaVersion:1,appId:'example.counter',name:'计数器',kind:'game',version:'1.0.0',entry:'index.html',permissions:[],devices:{desktop:'window'}},null,2);
 const files=[{name:'aitab.manifest.json',data:manifest},{name:'index.html',data:'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>计数器</title></head><body><button id="counter">0</button><script src="game.js"></script></body></html>'},{name:'game.js',data:`const counter=document.getElementById('counter');let n=0,cache;
counter.addEventListener('click',()=>{counter.textContent=String(++n);cache?.setStorage({key:'score',data:JSON.stringify(n)}).catch(()=>{});});
(async()=>{const sdk=window.aitab;if(!sdk)return;const info=await sdk.ready;if(info.sdkVersion!==1||typeof sdk.miniTool.getStorage!=='function'||typeof sdk.miniTool.setStorage!=='function')return;cache=sdk.miniTool;try{const {data}=await cache.getStorage({key:'score'});if(n===0&&data){const v=JSON.parse(data);if(Number.isSafeInteger(v)){n=v;counter.textContent=String(v);}}}catch{}})();`}];
 const example=buildZip(files);assertInspectable(inspectPackage(example));
 const extras=[{name:'SKILL.md',data:guide},{name:'manifest.template.json',data:manifest},{name:'sdk.d.ts',data:await readFile(path.join(root,'source/workers/assets/creator/sdk.d.ts'))},{name:'aitab-check.mjs',data:await readFile(path.join(output,'aitab-check.mjs'))},...files.map(f=>({...f,name:'examples/counter/'+f.name}))];
 extras.push({name:'examples/services.js',data:`// Call from a user action. Display errors using textContent, never innerHTML.
async function callService(name,args){
  const sdk=window.aitab;if(!sdk||(await sdk.ready).sdkVersion!==1)throw Error('宿主版本不支持');
  if(typeof sdk.miniTool[name]!=='function')throw Error('能力未开放');
  return sdk.miniTool[name](args);
}
async function saveCheckpoint(content){
  const {data}=await callService('addCloudStorage',{collection:'saves',items:[{content}]});
  if(data[0]?.status!=='SUCCESS')throw Error('未确认保存成功，请先核对存档');return data[0].id;
}
async function showRank(output){try{const {data}=await callService('getRankList',{period:'week'});output.textContent=data.map(r=>r.rank+' '+(r.nickname??'匿名')+' '+r.score).join('\\n')||'本周暂无成绩';}catch{output.textContent='暂时无法读取排行榜';}}
async function showAnswer(output,modelName,text){try{const sdk=window.aitab;if(!sdk||(await sdk.ready).sdkVersion!==1||typeof sdk.AI?.createModel!=='function')throw Error();const result=await sdk.AI.createModel(modelName).generateText({messages:[{role:'user',content:text}]});output.textContent=result.choices[0]?.message.content||'暂无回答';}catch{output.textContent='AI 暂不可用';}}
`});
 const dir=path.join(output,'guide');await mkdir(dir,{recursive:true});
 const escaped=guide.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 await Promise.all([writeFile(path.join(dir,'skill.zip'),buildZip(extras)),writeFile(path.join(dir,'spec.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AiTab 包规范 '+version+'</title><pre style="white-space:pre-wrap;max-width:76ch;margin:2rem auto;font:1rem/1.65 system-ui">'+escaped+'</pre></html>'),writeFile(path.join(dir,'counter.zip'),example)]);
}
