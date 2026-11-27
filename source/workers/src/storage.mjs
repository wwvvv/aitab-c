import {session,guardedBatch} from './security.mjs';
export function createStorage({db}){
 return {async usage(token){
  const owner=await session(db,token);
  const sql=`SELECT
   COALESCE((SELECT sum(length(CAST(document AS BLOB))) FROM documents WHERE owner_id=?1),0) AS documents,
   COALESCE((SELECT sum(length(CAST(content AS BLOB))) FROM notes_v2_chunks WHERE owner_id=?1),0) AS notes,
   COALESCE((SELECT length(CAST(legacy_snapshot AS BLOB)) FROM notes_state WHERE owner_id=?1),0) AS legacy_snapshot,
   COALESCE((SELECT sum(length(CAST(content AS BLOB))) FROM history_snapshot_chunks WHERE owner_id=?1),0) AS history,
   COALESCE((SELECT sum(size) FROM reader_books WHERE owner_id=?1),0) AS reader_bytes,
   (SELECT count(*) FROM reader_books WHERE owner_id=?1) AS reader_books,
   COALESCE((SELECT sum(size+thumb_size) FROM assets WHERE owner_id=?1 AND status<>'deleted'),0) AS asset_bytes,
   (SELECT count(*) FROM assets WHERE owner_id=?1 AND status<>'deleted') AS asset_files,
   COALESCE((SELECT sum(reserved_bytes) FROM asset_uploads WHERE owner_id=?1),0) AS asset_reserved`;
  const r=await guardedBatch(db,token,[db.prepare(sql).bind(owner.id),db.prepare('SELECT max_file_bytes,wallpaper_slots,book_slots,max_book_bytes FROM asset_settings WHERE singleton=1')]);const row=r[0].results[0],settings=r[1].results[0];
  return {semantics:{unit:'bytes',json:'UTF-8 bytes of serialized JSON in D1; chunk overlaps, metadata, indexes and receipts excluded',documents:'desktop and apps JSON',notes:'notes JSON including tombstones; legacy snapshot separately reported',history:'history snapshot JSON',reader:'Original file bytes including pending cleanup records',assets:'Originals plus thumbnails; pending uploads reported separately',excludes:['database overhead','backups','metadata and receipts','local browser storage','public catalog resources']},documents:{bytes:row.documents},notes:{bytes:row.notes,legacySnapshotBytes:row.legacy_snapshot},history:{bytes:row.history},reader:{bytes:row.reader_bytes,books:row.reader_books,maxFileBytes:settings.max_book_bytes,maxBooks:settings.book_slots},assets:{bytes:row.asset_bytes,files:row.asset_files,reservedBytes:row.asset_reserved,maxFileBytes:settings.max_file_bytes,maxWallpapers:settings.wallpaper_slots}};
 }};
}
