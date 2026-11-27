// Pure restore plan. Caller must hold the owner lock and check the preview
// version vector, then commit this plan, pre-restore snapshot and receipt together.
import {isDeepStrictEqual} from 'node:util';
import {parseNotesPush} from './notes-v2-protocol.mjs';
const fail=()=>{throw Object.assign(Error('Invalid history notes state'),{status:409});};
function content(note){
 if(!note||typeof note!=='object')fail();
 const parsed=parseNotesPush({deviceId:'history-validation',notes:[{action:'add',id:note.id,title:note.title,content:note.content,fixed:note.fixed,ct:note.ct,version:0,clientSeq:1,conflictOf:note.conflictOf??null}]}).notes[0];
 return {id:parsed.id,title:parsed.title,content:parsed.content,fixed:parsed.fixed,ct:parsed.ct,conflictOf:parsed.conflictOf};
}
function indexed(rows,server){
 if(!Array.isArray(rows))fail();const map=new Map();
 for(const row of rows){const value=content(row);if(map.has(value.id))fail();
  if(server&&(!Number.isSafeInteger(row.version)||row.version<1||typeof row.deleted!=='boolean'))fail();
  if(!server&&row.deleted===true)fail();
  map.set(value.id,server?{...value,version:row.version,deleted:row.deleted}:value);
 }return map;
}
export function snapshotVisibleNotes(rows){
 return [...indexed(rows,true).values()].filter(row=>!row.deleted).map(content);
}
export function planNotesRestore(currentRows,snapshotRows,{cursor,now,requestId}){
 if(!Number.isSafeInteger(cursor)||cursor<0||!Number.isSafeInteger(now)||now<1||typeof requestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))fail();
 const current=indexed(currentRows,true),target=indexed(snapshotRows,false),changes=[];
 let nextCursor=cursor;
 function put(value,previous,deleted){
  const version=(previous?.version??0)+1;
  if(!Number.isSafeInteger(version)||!Number.isSafeInteger(++nextCursor))fail();
  changes.push({cursor:nextCursor,note:{...value,version,deleted,ut:now,deviceId:'history:'+requestId,clientSeq:1}});
 }
 for(const [id,value] of target){const previous=current.get(id);
  if(!previous||previous.deleted||!isDeepStrictEqual(content(previous),value))put(value,previous,false);
 }
 for(const [id,previous] of current)if(!previous.deleted&&!target.has(id))put(content(previous),previous,true);
 return {changes,cursor:nextCursor};
}
