import {createSessionTransaction} from './documents.mjs';
import {READER_MAX_FILE_BYTES,READER_MAX_BOOKS,READER_MAX_LIBRARY_BYTES} from './reader-contract.mjs';

const count=value=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid storage aggregate');return n;};
const semantics=Object.freeze({
 unit:'bytes',
 json:'UTF-8 bytes of PostgreSQL jsonb text, including JSON syntax; not physical database size',
 documents:'documents.document (desktop and apps); legacy notes embedded in apps are included here',
 notes:'notes_v2.document including tombstones; legacySnapshotBytes separately measures notes_state.legacy_snapshot, which may duplicate documents; receipts excluded',
 history:'history_snapshots.snapshot; excludes labels and receipts',
 reader:'reader_books.size (original file bytes); excludes metadata and progress',
 assets:'assets.size + thumb_size for non-deleted files; pending upload reservations reported separately',
 excludes:['database overhead, indexes and WAL','backups','receipt tables','other metadata and AI logs','temporary conversion buffers','public assets','local browser storage'],
 unavailable:'null means the corresponding table is not installed, not zero',
});
export function createStorage({pool,assetLimits=null}){
 const transaction=createSessionTransaction(pool);
 return {usage:token=>transaction(token,async(db,owner)=>{
  const tables=(await db.query(`SELECT to_regclass('aitab_lite.notes_v2') IS NOT NULL AS notes,
    to_regclass('aitab_lite.notes_state') IS NOT NULL AS notes_state,
    to_regclass('aitab_lite.history_snapshots') IS NOT NULL AS history,
    to_regclass('aitab_lite.reader_books') IS NOT NULL AS reader,
    to_regclass('aitab_lite.assets') IS NOT NULL AS assets,
    to_regclass('aitab_lite.asset_uploads') IS NOT NULL AS asset_uploads`)).rows[0];
  // Each owner-filtered aggregate runs in the same statement snapshot. Optional
  // tables may be absent on installations where their migrations were not applied.
  const row=(await db.query(`SELECT
    (SELECT COALESCE(sum(octet_length(convert_to(document::text,'UTF8'))),0) FROM aitab_lite.documents WHERE owner_id=$1) AS documents,
    ${tables.notes?"(SELECT COALESCE(sum(octet_length(convert_to(document::text,'UTF8'))),0) FROM aitab_lite.notes_v2 WHERE owner_id=$1)":"NULL"} AS notes,
    ${tables.history?"(SELECT COALESCE(sum(octet_length(convert_to(snapshot::text,'UTF8'))),0) FROM aitab_lite.history_snapshots WHERE owner_id=$1)":"NULL"} AS history,
    ${tables.reader?"(SELECT COALESCE(sum(size),0) FROM aitab_lite.reader_books WHERE owner_id=$1)":"NULL"} AS reader_bytes,
    ${tables.notes_state?"(SELECT COALESCE(sum(octet_length(convert_to(legacy_snapshot::text,'UTF8'))),0) FROM aitab_lite.notes_state WHERE owner_id=$1)":"NULL"} AS legacy_snapshot,
    ${tables.reader?"(SELECT count(*) FROM aitab_lite.reader_books WHERE owner_id=$1)":"NULL"} AS reader_books,
    ${tables.assets?"(SELECT COALESCE(sum(size+thumb_size),0) FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted')":"NULL"} AS asset_bytes,
    ${tables.assets?"(SELECT count(*) FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted')":"NULL"} AS asset_files,
    ${tables.asset_uploads?"(SELECT COALESCE(sum(reserved_bytes),0) FROM aitab_lite.asset_uploads WHERE owner_id=$1)":"NULL"} AS asset_reserved`,[owner])).rows[0];
  let reader=null;
  if(tables.reader){
   const bytes=count(row.reader_bytes),books=count(row.reader_books);
   reader={bytes,books,limits:{fileBytes:READER_MAX_FILE_BYTES,books:READER_MAX_BOOKS,bytes:READER_MAX_LIBRARY_BYTES},
    remaining:{books:Math.max(0,READER_MAX_BOOKS-books),bytes:Math.max(0,READER_MAX_LIBRARY_BYTES-bytes)},
    exceeded:{books:books>READER_MAX_BOOKS,bytes:bytes>READER_MAX_LIBRARY_BYTES}};
  }
  const limits=typeof assetLimits==='function'?await assetLimits(db):assetLimits;
  return {semantics,documents:{bytes:count(row.documents)},notes:{bytes:tables.notes?count(row.notes):null,legacySnapshotBytes:tables.notes_state?count(row.legacy_snapshot):null},
   history:tables.history?{bytes:count(row.history)}:null,reader,
   assets:tables.assets?{bytes:count(row.asset_bytes),files:count(row.asset_files),reservedBytes:tables.asset_uploads?count(row.asset_reserved):0,
    limits:limits?{bytes:limits.limitBytes,fileBytes:limits.maxFileBytes}:null}:null};
 })};
}
