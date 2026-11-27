import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {adaptItabSportContent} from '../src/itab-2331-components.mjs';

// Run the pinned DOM renderer separately so its document never leaks to other tests.
if(process.argv[2]!=='render'){
 test('native sports mounts empty, renders failure, and retries without corrupting optimized children',()=>{
  const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'render'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
 });
}else{
 class Node {
  constructor(type,name='',value=''){this.nodeType=type;this.tagName=name.toUpperCase();this.nodeValue=value;this.children=[];this.parentNode=null;this.attributes={};this.handlers=new Map();this.style={setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}};}
  get nextSibling(){const list=this.parentNode?.children;return list?.[list.indexOf(this)+1]||null;}
  get textContent(){return this.nodeType===1?this.children.filter(n=>n.nodeType!==8).map(n=>n.textContent).join(''):this.nodeValue;}
  set textContent(value){for(const child of this.children)child.parentNode=null;this.children=[];if(value)this.insertBefore(new Node(3,'',String(value)),null);}
  insertBefore(child,anchor){child.parentNode?.removeChild(child);const index=anchor?this.children.indexOf(anchor):this.children.length;assert.ok(index>=0);this.children.splice(index,0,child);child.parentNode=this;}
  removeChild(child){const index=this.children.indexOf(child);assert.ok(index>=0);this.children.splice(index,1);child.parentNode=null;}
  setAttribute(key,value){this.attributes[key]=String(value);}
  removeAttribute(key){delete this.attributes[key];}
  addEventListener(name,handler){this.handlers.set(name,handler);}
  removeEventListener(name){this.handlers.delete(name);}
  click(){this.handlers.get('click')?.({type:'click',target:this,timeStamp:Date.now()});}
 }
 globalThis.document={createElement:name=>new Node(1,name),createElementNS:(_,name)=>new Node(1,name),createTextNode:value=>new Node(3,'',value),createComment:value=>new Node(8,'',value),querySelector:()=>null};
 globalThis.Element=Node;globalThis.SVGElement=class {};
 const vue=await import(new URL('../../../../source/vendor/itab-2.3.31/chunks/vendor-vue-Nq1w0RH7.js',import.meta.url));
 const Column={props:['label'],render(){return vue.W('span',null,this.label);}};
 const Table={props:['data','emptyText'],render(){return vue.W('section',null,[vue.W('p',null,this.data.length?this.data.map(row=>row.matchName).join(','):this.emptyText),...(this.$slots.default?.()||[])]);}};
 const Button={props:['type','plain'],render(){return vue.W('button',{type:'button'},this.$slots.default?.());}};
 let response=null,calls=0;
 const source=adaptItabSportContent(await readFile(new URL('../../../../source/vendor/itab-2.3.31/chunks/Content-CiUZm1pp.js',import.meta.url))).toString();
 const start=source.indexOf('const E={key:0}'),end=source.indexOf(',sa={class:',start);
 assert.ok(start>=0&&end>start);
 const context={a:vue.s,e:vue.d,t:vue.k,l:vue.Q,s:vue.E,o:vue.G,r:vue.W,i:vue.P,n:vue.F,d:vue.aa,c:vue.V,u:vue.u,p:vue.I,m:vue.K,f:vue.U,y:vue.S,
  M:Column,_:Table,w:{},j:Button,AbortController,A:{isCancel:()=>false},L:value=>String(value),X:(component,attrs)=>Object.assign(component,Object.fromEntries(attrs)),
  B:async()=>{calls++;if(response instanceof Error)throw response;return{data:response};}};
 vm.runInNewContext(source.slice(start,end)+';globalThis.Match=la;',context);
 const params=vue.r({date:'2026-11-17',source:'hot'}),root=new Node(1,'main'),errors=[];
 const Parent={__scopeId:'data-m3-host',render(){return vue.E(),vue.H(context.Match,{params:params.value},null,8,['params']);}};
 const app=vue.at(Parent);app.config.errorHandler=error=>errors.push(error.message);app.mount(root);
 const flush=async()=>{await new Promise(setImmediate);await vue.A();};
 await flush();assert.ok(root.textContent.includes('暂无赛事'),root.textContent);assert.equal(calls,1);
 response=Error('request unavailable');params.value={date:'2026-11-18',source:'hot'};await flush();
 assert.ok(root.textContent.includes('赛事加载失败，点击重试'),root.textContent);assert.ok(!root.textContent.includes('暂无赛事'));
 function findButton(node){if(node.tagName==='BUTTON')return node;for(const child of node.children){const found=findButton(child);if(found)return found;}}
 response=[{matchName:'回归赛事'}];const button=findButton(root);assert.ok(button);button.click();await flush();
 assert.ok(root.textContent.includes('回归赛事'),root.textContent);assert.ok(!root.textContent.includes('点击重试'));assert.equal(calls,3);
 assert.deepEqual(errors,[]);app.unmount();assert.equal(root.textContent,'');
}
