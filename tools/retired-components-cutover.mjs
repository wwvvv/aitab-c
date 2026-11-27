import {isDeepStrictEqual} from 'node:util';

// Independent specification: only listed nav entries may be removed.
function expectedDesktop(desktop, removed) {
 if(!desktop || typeof desktop!=='object' || !Array.isArray(desktop.navConfig)) return desktop;
 function entries(items) {
  return items.filter(item=>!(item && typeof item==='object' && removed.has(item.component))).map(item=>{
   if(!item || typeof item!=='object' || !Array.isArray(item.children)) return item;
   return {...item,children:entries(item.children)};
  });
 }
 return {...desktop,navConfig:entries(desktop.navConfig)};
}

// Project away only fields this operation can change. Names are quoted by PostgreSQL.
async function snapshot(db) {
 const tables=(await db.query("SELECT tablename,format('%I.%I',schemaname,tablename) AS qualified FROM pg_tables WHERE schemaname='aitab_lite' ORDER BY tablename")).rows;
 const result={};
 for(const {tablename,qualified} of tables) {
  let projection='to_jsonb(t)';
  if(tablename==='documents') projection="CASE WHEN t.kind='desktop' THEN to_jsonb(t)-'document'-'revision'-'updated_at' ELSE to_jsonb(t) END";
  if(tablename==='site_settings') projection="to_jsonb(t)-'default_desktop'-'revision'";
  const sql="SELECT count(*)::int AS count,encode(sha256(convert_to(COALESCE(string_agg(row_hash,'' ORDER BY row_hash),''),'UTF8')),'hex') AS sha256 FROM (SELECT encode(sha256(convert_to(("+projection+")::text,'UTF8')),'hex') AS row_hash FROM "+qualified+' t) hashes';
  result[tablename]=(await db.query(sql)).rows[0];
 }
 return result;
}

export async function removeRetiredComponents(pool, transform, removedComponents) {
 const removed=new Set(removedComponents);
 const db=await pool.connect();
 try {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await db.query("SET LOCAL lock_timeout = '10s'");
  await db.query('SELECT pg_advisory_xact_lock(1145326665,5521730)');
  await db.query('LOCK TABLE aitab_lite.documents, aitab_lite.site_settings IN SHARE ROW EXCLUSIVE MODE');
  const before=await snapshot(db);
  const converted={desktops:0,templates:0},expectedRows=new Map();
  const rows=(await db.query("SELECT owner_id,revision,document FROM aitab_lite.documents WHERE kind='desktop' FOR UPDATE")).rows;
  for(const row of rows) {
   const result=transform(row.document);
   if(!isDeepStrictEqual(result,expectedDesktop(row.document,removed))) throw Error('Invalid desktop conversion');
   if(!isDeepStrictEqual(transform(result),result)) throw Error('Desktop conversion is not idempotent');
   const changed=!isDeepStrictEqual(result,row.document);
   expectedRows.set(row.owner_id,{document:result,revision:(BigInt(row.revision)+(changed?1n:0n)).toString()});
   if(!changed) continue;
   await db.query("UPDATE aitab_lite.documents SET document=$2::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=$1 AND kind='desktop'",[row.owner_id,JSON.stringify(result)]);
   converted.desktops++;
  }
  const settings=(await db.query('SELECT default_desktop,revision FROM aitab_lite.site_settings WHERE singleton FOR UPDATE')).rows[0];
  let expectedSettings=settings;
  if(settings?.default_desktop!==null && settings?.default_desktop!==undefined) {
   const result=transform(settings.default_desktop);
   if(!isDeepStrictEqual(result,expectedDesktop(settings.default_desktop,removed))) throw Error('Invalid template conversion');
   if(!isDeepStrictEqual(transform(result),result)) throw Error('Template conversion is not idempotent');
   const changed=!isDeepStrictEqual(result,settings.default_desktop);
   expectedSettings={default_desktop:result,revision:(BigInt(settings.revision)+(changed?1n:0n)).toString()};
   if(changed) {
    await db.query('UPDATE aitab_lite.site_settings SET default_desktop=$1::jsonb,revision=revision+1 WHERE singleton',[JSON.stringify(result)]);
    converted.templates++;
   }
  }
  const finalRows=(await db.query("SELECT owner_id,revision,document FROM aitab_lite.documents WHERE kind='desktop'")).rows;
  if(finalRows.length!==expectedRows.size || finalRows.some(row=>!isDeepStrictEqual({document:row.document,revision:String(row.revision)},expectedRows.get(row.owner_id)))) throw Error('Stored desktop differs');
  const finalSettings=(await db.query('SELECT default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];
  if(!isDeepStrictEqual(finalSettings,expectedSettings)) throw Error('Stored template differs');
  const after=await snapshot(db);
  if(!isDeepStrictEqual(before,after)) throw Error('Protected data changed');
  await db.query('COMMIT');
  return {before,after,converted};
 } catch(error) {await db.query('ROLLBACK').catch(()=>{});throw error;}
 finally {db.release();}
}
