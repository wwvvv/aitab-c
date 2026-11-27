// Keep each response below the dedicated proxy limit, without skipping a cursor.
export const NOTES_PAGE_BYTES=4*1024*1024;
export const NOTES_PAGE_ROWS=100;
export function notesSyncPage(rows,since,current,{byteLimit=NOTES_PAGE_BYTES,rowLimit=NOTES_PAGE_ROWS}={}){
 const updates=[],deletes=[];let bytes=128,last=since,count=0;
 for(const row of rows){
  const cursor=Number(row.cursor),note=row.document;
  if(!Number.isSafeInteger(cursor)||cursor<=last||cursor>current)throw Error('Invalid notes cursor order');
  const value=note.deleted?{id:note.id,version:note.version}:note;
  const size=Buffer.byteLength(JSON.stringify(value),'utf8')+1;
  if(count>=rowLimit||bytes+size>byteLimit){if(!count)throw Object.assign(Error('Note exceeds sync page size'),{status:413});break;}
  (note.deleted?deletes:updates).push(value);bytes+=size;last=cursor;count++;
 }
 const hasMore=count<rows.length;
 return {updates,deletes,serverTime:hasMore?last:current,hasMore};
}
