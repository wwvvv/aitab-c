import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {buildCreatorGuide} from './build-creator-guide.mjs';
import {readZipDirectory,readZipEntry} from '../source/workers/src/packages/zip.mjs';

test('downloaded creator example hides unavailable capabilities and handles empty AI results',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'creator-guide-'));
 try{
  await mkdir(path.join(root,'docs/platform-plan-v3'),{recursive:true});
  await mkdir(path.join(root,'source/workers/assets/creator'),{recursive:true});
  const output=path.join(root,'out');await mkdir(output);
  await writeFile(path.join(root,'docs/platform-plan-v3/CREATOR_PUBLISHING.md'),'# CREATOR_PUBLISHING v1.0\n4. 替换对照：\n规则\n6. 收尾：\n结束');
  await writeFile(path.join(root,'source/workers/assets/creator/sdk.d.ts'),'');
  await writeFile(path.join(output,'aitab-check.mjs'),'');
  await buildCreatorGuide(root,output);
  const archive=await readFile(path.join(output,'guide/skill.zip'));
  const entry=readZipDirectory(archive).files.find(item=>item.name==='examples/services.js');
  const source=readZipEntry(archive,entry).toString('utf8');
  const counterScript=readZipEntry(archive,readZipDirectory(archive).files.find(item=>item.name==='examples/counter/game.js')).toString('utf8');
  const status={},counter={addEventListener(_,fn){this.click=fn;}};
  await vm.runInNewContext(counterScript,{window:{},document:{getElementById:id=>id==='counter'?counter:status}});
  counter.click();assert.equal(counter.textContent,'1');assert.equal(status.textContent,'版本未知');
  const sdk={ready:Promise.resolve({sdkVersion:1}),miniTool:{},AI:{}};
  let now=0,reads=0;
  const ctx={window:{aitab:sdk},Error,Date:{now:()=>now}};vm.createContext(ctx);vm.runInContext(source,ctx);
  assert.equal(await ctx.saveCheckpoint('x'),null);
  const rank={textContent:''};await ctx.showRank(rank);assert.equal(rank.textContent,'排行榜未开放');
  const answer={textContent:''};await ctx.showAnswer(answer,'model','x');assert.equal(answer.textContent,'AI 暂不可用');
  const save={hidden:false};
  sdk.miniTool.addCloudStorage=async()=>{throw {errCode:1006};};
  sdk.miniTool.getRankList=async()=>{throw {errCode:1005};};
  assert.equal(await ctx.saveCheckpoint({level:1},save),null);assert.equal(save.hidden,true);
  await ctx.showRank(rank);assert.equal(rank.hidden,true);
  sdk.miniTool.addCloudStorage=async()=>({data:[{status:'SUCCESS',id:'saved'}]});
  sdk.miniTool.getRankList=async()=>({data:++reads===1?[]:[{rank:1,nickname:'玩家',score:9}]});
  assert.equal(await ctx.saveCheckpoint({level:1},save),'saved');assert.equal(save.hidden,false);
  await ctx.showRank(rank);assert.equal(rank.hidden,false);assert.equal(rank.textContent,'本周暂无成绩');
  now=29999;await ctx.showRank(rank);assert.equal(reads,1);assert.equal(rank.textContent,'本周暂无成绩');
  now=30000;await ctx.showRank(rank);assert.equal(reads,2);assert.equal(rank.textContent,'1 玩家 9');
  sdk.AI.createModel=()=>({generateText:async()=>({})});
  await ctx.showAnswer(answer,'model','x');assert.equal(answer.textContent,'暂无回答');
  sdk.AI.createModel=()=>({generateText:async()=>({choices:[{message:{content:'ok'}}]})});
  await ctx.showAnswer(answer,'model','x');assert.equal(answer.textContent,'ok');
 }finally{await rm(root,{recursive:true,force:true});}
});
