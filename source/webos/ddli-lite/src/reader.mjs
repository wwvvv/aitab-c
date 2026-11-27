import {createHash,randomUUID} from 'node:crypto';
import {createSessionTransaction} from './documents.mjs';
import {READER_MAX_FILE_BYTES,READER_MAX_BOOKS,READER_MAX_LIBRARY_BYTES,READER_DEFAULT_PROGRESS,readerBookId,readerMetadata,readerProgress,readerLightReadPatch,readerFailure as fail} from './reader-contract.mjs';
const fields='id,title,author,format,size,sha256,progress,created_at AS "createdAt",updated_at AS "updatedAt",last_read_at AS "lastReadAt"';
const dto=row=>({...row,progress:{...READER_DEFAULT_PROGRESS,...row.progress}});
export function createReader({pool}){
 const transaction=createSessionTransaction(pool);
 return {
  list:token=>transaction(token,async(db,owner)=>({books:(await db.query(`SELECT ${fields} FROM aitab_lite.reader_books WHERE owner_id=$1 ORDER BY last_read_at DESC NULLS LAST,created_at DESC`,[owner])).rows.map(dto)})),
  async importBook(token,input){
   const metadata=readerMetadata(input),bytes=input.bytes;
   if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>READER_MAX_FILE_BYTES)throw fail(bytes?.length>READER_MAX_FILE_BYTES?413:400,'书籍不能为空，单本不能超过 15 MiB');
   if(metadata.format==='epub'&&(bytes.length<4||bytes.readUInt32LE(0)!==0x04034b50))throw fail(400,'文件不是有效的 EPUB 压缩包');
   const sha256=createHash('sha256').update(bytes).digest('hex');
   return transaction(token,async(db,owner)=>{
    // Serialize shelf mutations for this owner, so quota checks and duplicates see deletions in order.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1145326666))',[owner]);
    const previous=(await db.query(`SELECT ${fields} FROM aitab_lite.reader_books WHERE owner_id=$1 AND sha256=$2`,[owner,sha256])).rows[0];
    if(previous)return {book:dto(previous),duplicate:true};
    const quota=(await db.query('SELECT count(*)::int AS count,COALESCE(sum(size),0)::bigint AS bytes FROM aitab_lite.reader_books WHERE owner_id=$1',[owner])).rows[0];
    if(quota.count>=READER_MAX_BOOKS||Number(quota.bytes)+bytes.length>READER_MAX_LIBRARY_BYTES)throw fail(409,'书架最多 50 本、总计 150 MiB，请先移除不需要的书籍');
    const row=(await db.query(`INSERT INTO aitab_lite.reader_books(id,owner_id,title,author,format,size,sha256,file) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${fields}`,[randomUUID(),owner,metadata.title,metadata.author,metadata.format,bytes.length,sha256,bytes])).rows[0];
    return {book:dto(row),duplicate:false};
   });
  },
  file(token,bookId){const id=readerBookId(bookId);return transaction(token,async(db,owner)=>{
   const row=(await db.query('SELECT file AS bytes,format,title FROM aitab_lite.reader_books WHERE owner_id=$1 AND id=$2',[owner,id])).rows[0];
   if(!row)throw fail(404,'书籍不存在');return row;
  });},
  saveProgress(token,bookId,input){const id=readerBookId(bookId),progress=readerProgress(input);return transaction(token,async(db,owner)=>{
   const row=(await db.query(`UPDATE aitab_lite.reader_books SET progress=progress || $3::jsonb,updated_at=now(),last_read_at=now() WHERE owner_id=$1 AND id=$2 RETURNING ${fields}`,[owner,id,JSON.stringify(progress)])).rows[0];
   if(!row)throw fail(404,'书籍不存在');return {book:dto(row)};
  });},
  saveLightRead(token,bookId,input){const id=readerBookId(bookId),patch=readerLightReadPatch(input);return transaction(token,async(db,owner)=>{
   const reading=Object.hasOwn(patch,'location')||Object.hasOwn(patch,'progress');
   const row=(await db.query(`UPDATE aitab_lite.reader_books SET
    progress=jsonb_set(progress,'{lightread}',COALESCE(progress->'lightread','{}'::jsonb) || $3::jsonb,true),
    title=COALESCE($3::jsonb->>'title',title),author=COALESCE($3::jsonb->>'author',author),
    updated_at=now(),last_read_at=CASE WHEN $4 THEN now() ELSE last_read_at END
    WHERE owner_id=$1 AND id=$2 RETURNING ${fields}`,[owner,id,JSON.stringify(patch),reading])).rows[0];
   if(!row)throw fail(404,'书籍不存在');return {book:dto(row)};
  });},
  remove(token,bookId){const id=readerBookId(bookId);return transaction(token,async(db,owner)=>{
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 1145326666))',[owner]);
   if(!(await db.query('DELETE FROM aitab_lite.reader_books WHERE owner_id=$1 AND id=$2',[owner,id])).rowCount)throw fail(404,'书籍不存在');
   return {deleted:true};
  });}
 };
}
