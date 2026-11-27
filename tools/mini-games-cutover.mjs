import {isDeepStrictEqual} from 'node:util';

// A non-games node must retain its shape and every value outside retired nodes.
function assertOnlyGamesChanged(before, after) {
 if(isDeepStrictEqual(before,after)) return;
 if(before && typeof before==='object' && !Array.isArray(before) && before.component==='games') {
  if(!after || typeof after!=='object' || Array.isArray(after) || after.component==='games') throw Error('Invalid games conversion');
  for(const key of ['id','size','pos']) if(Object.hasOwn(before,key) && !isDeepStrictEqual(before[key],after[key])) throw Error('Games layout changed');
  if(Object.hasOwn(before,'children')) assertOnlyGamesChanged(before.children,after.children);
  return;
 }
 if(!before || typeof before!=='object') {if(!isDeepStrictEqual(before,after)) throw Error('Non-games data changed');return;}
 if(!after || typeof after!=='object' || Array.isArray(before)!==Array.isArray(after) || !isDeepStrictEqual(Object.keys(before).sort(),Object.keys(after).sort())) throw Error('Non-games data changed');
 for(const key of Object.keys(before)) assertOnlyGamesChanged(before[key],after[key]);
}

export async function snapshotMiniGames(db) {
 const result={};
 const tables=[
  ['desktops','documents',"WHERE kind='desktop'"],
  ['otherDocuments','documents',"WHERE kind<>'desktop'"],
  ['readerBooks','reader_books',''],
  ['widgets','public_widgets',''],
  ['otherWidgets','public_widgets',"WHERE original->>'component' IS DISTINCT FROM 'games'"],
  ['settings','site_settings',''],
  ['settingsOther','site_settings','',"to_jsonb(t)-'default_desktop'-'revision'"],
  ['historySnapshots','history_snapshots',''],
  ['historyReceipts','history_receipts','']
 ];
 for(const [key,table,filter,projection='to_jsonb(t)'] of tables) {
  const sql="SELECT count(*)::int AS count, encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash), ''), 'UTF8')), 'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(("+projection+")::text, 'UTF8')), 'hex') AS row_hash FROM aitab_lite."+table+' t '+filter+') hashes';
  result[key]=(await db.query(sql)).rows[0];
 }
 return result;
}

// Caller supplies the application transformer so this module also runs in a container.
export async function cutoverMiniGames(pool, retireMiniGamesDesktop) {
 const db=await pool.connect();
 try {
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout = '10s'");
  await db.query('SELECT pg_advisory_xact_lock(1145326665,5521730)');
  await db.query('LOCK TABLE aitab_lite.documents, aitab_lite.site_settings IN SHARE ROW EXCLUSIVE MODE');
  const before=await snapshotMiniGames(db);
  let desktops=0,templates=0;
  const rows=(await db.query("SELECT owner_id,document FROM aitab_lite.documents WHERE kind='desktop' FOR UPDATE")).rows;
  for(const row of rows) {
   const converted=retireMiniGamesDesktop(row.document);
   if(converted===row.document) continue;
   assertOnlyGamesChanged(row.document,converted);
   if(retireMiniGamesDesktop(converted)!==converted) throw Error('Desktop conversion is not idempotent');
   await db.query("UPDATE aitab_lite.documents SET document=$2::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=$1 AND kind='desktop'",[row.owner_id,JSON.stringify(converted)]);
   desktops++;
  }
  const settings=(await db.query('SELECT default_desktop FROM aitab_lite.site_settings WHERE singleton FOR UPDATE')).rows[0];
  if(settings?.default_desktop!==null && settings?.default_desktop!==undefined) {
   const converted=retireMiniGamesDesktop(settings.default_desktop);
   if(converted!==settings.default_desktop) {
    assertOnlyGamesChanged(settings.default_desktop,converted);
    if(retireMiniGamesDesktop(converted)!==converted) throw Error('Template conversion is not idempotent');
    await db.query('UPDATE aitab_lite.site_settings SET default_desktop=$1::jsonb,revision=revision+1 WHERE singleton',[JSON.stringify(converted)]);
    templates++;
   }
  }
  const after=await snapshotMiniGames(db);
  for(const key of ['otherDocuments','readerBooks','widgets','otherWidgets','settingsOther','historySnapshots','historyReceipts'])
   if(!isDeepStrictEqual(before[key],after[key])) throw Error('Protected data changed');
  if(before.desktops.count!==after.desktops.count || before.settings.count!==after.settings.count) throw Error('Row count changed');
  await db.query('COMMIT');
  return {before,after,converted:{desktops,templates}};
 } catch(error) {await db.query('ROLLBACK').catch(()=>{});throw error;}
 finally {db.release();}
}
