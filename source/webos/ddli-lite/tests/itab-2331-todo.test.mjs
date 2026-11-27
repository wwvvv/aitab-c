import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {adaptItabTodoContent} from '../src/itab-2331-todo.mjs';

const source=adaptItabTodoContent(await readFile(new URL('../../../vendor/itab-2.3.31/chunks/Content-BTdy6W5b.js',import.meta.url))).toString();
function fixture(row){
 const timers=[],node=(type,props,children)=>({type,props,children:children?.default?children.default():children});
 const context={
  X:component=>component,u:()=>{},h:node,p:node,f:node,_:node,
  D:'TransitionGroup',g:'Fragment',e:'Icon',l:'Input',a:'Date',o:'Popover',
  H:'Check',J:'More',N:'Delete',Z:'Color',R:()=>({text:'今天',color:''}),
  v:value=>value,V:value=>value,w:handler=>handler,j:value=>value,
  k:(rows,render)=>rows.map(render),b:slot=>slot,I:()=>null,x:String,
  K:()=>{},window:{setTimeout:callback=>timers.push(callback)},
 };
 const constants=source.indexOf('he=['),start=source.indexOf('be=X({__name:"TodoList"'),end=source.indexOf(',ge=X',start);
 assert.ok(constants>=0&&start>constants&&end>start);
 const component=vm.runInNewContext('const '+source.slice(constants,start-1)+';'+source.slice(start+3,end),context);
 const props={data:[row],showType:'card',isDone:false};
 const render=component.setup(props,{emit:()=>{}});
 function find(type){
  const visit=value=>{
   if(!value)return;
   if(Array.isArray(value)){for(const child of value){const found=visit(child);if(found)return found;}return;}
   return value.type===type?value:visit(value.children);
  };
  return visit(render({},[]));
 }
 return {props,find,finishAnimation:()=>{for(const callback of timers.splice(0))callback();}};
}

test('native completion control exposes the task and its changing checked state',()=>{
 const row={id:'task-1',content:'保存后继续处理',done:false};
 const f=fixture(row),control=f.find('button');
 assert.equal(control.props.role,'checkbox');
 assert.equal(control.props['aria-label'],row.content);
 assert.equal(control.props['aria-checked'],false);
 control.props.onClick({});
 f.finishAnimation();
 assert.equal(row.done,true);
 f.props.isDone=true;
 const completed=f.find('button');
 assert.equal(completed.props['aria-checked'],true);
 completed.props.onClick({});
 assert.equal(row.done,false);
});

test('renaming a task updates its control name and the editor remains identifiable',()=>{
 const row={id:'task-2',content:'原任务',done:false};
 const f=fixture(row),editor=f.find('Input');
 assert.equal(editor.props['aria-label'],'任务内容');
 editor.props['onUpdate:modelValue']('修改后的中文任务 English');
 assert.equal(f.find('button').props['aria-label'],'修改后的中文任务 English');
 editor.props['onUpdate:modelValue']('');
 assert.equal(f.find('button').props['aria-label'],'未命名任务');
});
