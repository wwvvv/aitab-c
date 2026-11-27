import {createHash} from 'node:crypto';

export const todoContentModulePath='/chunks/Content-BTdy6W5b.js';
export function adaptItabTodoContent(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='cb1c91acc9997014126aa52bf872d53505199cf268246b7db62ecc6f1465bef1')throw Error('ITAB_TODO_CONTENT_CHANGED');
 let source=bytes.toString();
 for(const [before,after] of [
  ['he=["onClick"]','he=["onClick","aria-label","aria-checked"]'],
  ['f("button",{class:v(["todo-check size-4 cursor-pointer rounded relative",{done:t.isDone}])',
   'f("button",{type:"button",role:"checkbox","aria-label":e.content||"未命名任务","aria-checked":t.isDone,class:v(["todo-check size-4 cursor-pointer rounded relative",{done:t.isDone}])'],
  ['type:"textarea",size:"small",modelValue:e.content','type:"textarea",size:"small","aria-label":"任务内容",modelValue:e.content'],
 ]){
  if(source.split(before).length!==2)throw Error('ITAB_TODO_CONTENT_SEAM_CHANGED');
  source=source.replace(before,after);
 }
 return Buffer.from(source);
}

export const todoStoreModulePath='/chunks/store-s8m-GpnK.js';

// Replay only this tab's changes; retain unrelated durable rows and both sides
// of a concurrent edit, as the native notes recovery path does.
export function mergeItabTodoCheckpoint(base,rows,stored,newId){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const before=new Map(base.map(row=>[row.id,row])),local=new Map(rows.map(row=>[row.id,row]));
 const result=new Map(stored.map(row=>[row.id,row]));
 for(const [id,row] of before)if(!local.has(id)&&same(result.get(id),row))result.delete(id);
 for(const row of rows){
  const old=before.get(row.id),disk=result.get(row.id);
  if(same(old,row)||same(disk,row))continue;
  if(!same(disk,old)){
   const payload=({id,...value})=>JSON.stringify(value);
   if([...result.values()].some(value=>payload(value)===payload(row)))continue;
   const id=newId();result.set(id,{...row,id});
  }else result.set(row.id,row);
 }
 return [...result.values()];
}

export function createItabTodoCheckpoint(storage,tabId){
 const prefix='ddli2331-todo-checkpoint-v1:',owner=()=>storage.getItem('ddli2331-cache-owner');
 const scope=()=>prefix+encodeURIComponent(JSON.stringify(owner()))+':';
 const valid=rows=>Array.isArray(rows)&&rows.every(row=>row&&(typeof row.id==='string'&&row.id.length>0||Number.isSafeInteger(row.id)));
 return {
  owner,
  save(kind,base,rows){
   const key=scope()+tabId+':'+kind,raw=JSON.stringify({schema:1,owner:owner(),kind,base,rows});
   const previous=storage.getItem(key);
   try{storage.setItem(key,raw);return {key,raw,owner:owner()};}
   catch(error){console.warn('DDLI_TODO_CHECKPOINT_UNAVAILABLE',error?.name);return {key,previous,written:false,owner:owner()};}
  },
  read(kind){
   const entries=[];
   for(let i=0;i<storage.length;i++){
    const key=storage.key(i);if(!key?.startsWith(scope())||!key.endsWith(':'+kind))continue;
    const raw=storage.getItem(key),data=JSON.parse(raw);
    if(data?.schema!==1||data.owner!==owner()||data.kind!==kind||!valid(data.base)||!valid(data.rows))throw Error('Invalid todo recovery checkpoint');
    entries.push({key,raw,owner:owner(),data});
   }
   return entries;
  },
  remove(entry){const raw=entry?.written===false?entry.previous:entry?.raw;if(raw&&storage.getItem(entry.key)===raw)storage.removeItem(entry.key);},
 };
}

export function adaptItabTodoStore(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='b084fb05274860736e94a8b9bbd938b2fce19b3de7235d0c2e0274b184c399af')throw Error('ITAB_TODO_STORE_CHANGED');
 let source=bytes.toString();
 const support=mergeItabTodoCheckpoint.toString()+';'+createItabTodoCheckpoint.toString()+`;
 const ddliTodoCheckpoint=typeof localStorage==="undefined"?null:createItabTodoCheckpoint(localStorage,r());
 let ddliTodoOwner=ddliTodoCheckpoint?.owner();
 const ddliTodoBase={todo:[],todoFolder:[]},ddliTodoRecovery={todo:[],todoFolder:[]};
 function ddliTodoGuard(entry){if(ddliTodoCheckpoint&&(ddliTodoOwner!==ddliTodoCheckpoint.owner()||entry&&entry.owner!==ddliTodoCheckpoint.owner()))throw Error("Todo cache identity changed")}
 function ddliTodoSave(kind){ddliTodoGuard();return ddliTodoCheckpoint?.save(kind,ddliTodoBase[kind],A(kind==="todo"?i.value:l.value))}
 function ddliTodoRecover(kind,rows){ddliTodoBase[kind]=A(rows);ddliTodoRecovery[kind]=ddliTodoCheckpoint?.read(kind)||[];if(ddliTodoRecovery[kind].length){rows=Array.isArray(rows)?rows:[];for(const entry of ddliTodoRecovery[kind])rows=mergeItabTodoCheckpoint(entry.data.base,entry.data.rows,rows,()=>r())}return rows}
 function ddliTodoCommitted(kind,entry,rows){ddliTodoGuard(entry);ddliTodoBase[kind]=rows;ddliTodoCheckpoint?.remove(entry);for(const recovery of ddliTodoRecovery[kind])ddliTodoCheckpoint?.remove(recovery);ddliTodoRecovery[kind]=[];if(JSON.stringify(A(kind==="todo"?i.value:l.value))!==JSON.stringify(rows))ddliTodoSave(kind)}
 `;
 for(const [before,after] of [
  ['let P=Promise.resolve();',support+'let P=Promise.resolve();'],
  ['async function T(){return I(async()=>{','async function T(){const entry=ddliTodoSave("todo"),rows=A(i.value);return I(async()=>{ddliTodoGuard(entry);'],
  ['await e.set("todo",A(i.value))','ddliTodoGuard(entry);await e.set("todo",rows);ddliTodoCommitted("todo",entry,rows)'],
  ['async function F(){return I(async()=>{','async function F(){const entry=ddliTodoSave("todoFolder"),rows=A(l.value);return I(async()=>{ddliTodoGuard(entry);'],
  ['await e.set("todoFolder",A(l.value))','ddliTodoGuard(entry);await e.set("todoFolder",rows);ddliTodoCommitted("todoFolder",entry,rows)'],
  ['let t=await e.get("todo");','let t=ddliTodoRecover("todo",await e.get("todo"));'],
  ['const t=await e.get("todoFolder");','const t=ddliTodoRecover("todoFolder",await e.get("todoFolder")||M());'],
  ['finally{m--,y.value=!0}})()','finally{m--}if(ddliTodoRecovery.todo.length)await T();if(ddliTodoRecovery.todoFolder.length)await F();y.value=!0})()'],
  ['a.on(D,R),C(),','a.on(D,R),C().catch(error=>{if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("ddli-sync-error",{detail:error}))}),'],
  ['m||(E(),S())','m||(E(),ddliTodoSave("todo"),S())'],
  ['!m&&y.value&&L()','!m&&y.value&&(ddliTodoSave("todoFolder"),L())'],
  ['return _=!0,S.cancel(),m++,b(t)','return ddliTodoOwner=ddliTodoCheckpoint?.owner(),ddliTodoBase.todo=A(t),_=!0,S.cancel(),m++,b(t)'],
  ['return w=!0,L.cancel(),m++,O(t)','return ddliTodoOwner=ddliTodoCheckpoint?.owner(),ddliTodoBase.todoFolder=A(t),w=!0,L.cancel(),m++,O(t)'],
 ]){
  if(source.split(before).length!==2)throw Error('ITAB_TODO_STORE_SEAM_CHANGED');
  source=source.replace(before,after);
 }
 return Buffer.from(source);
}
