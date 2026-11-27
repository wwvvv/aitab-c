// Shared lock order for migration, incremental pushes, and legacy apps writes.
// Caller already owns member/session locks within the same SQL transaction.
export async function lockNotesState(db,owner){
  await db.query('INSERT INTO aitab_lite.notes_state(owner_id) VALUES($1) ON CONFLICT DO NOTHING',[owner]);
  return (await db.query('SELECT enabled,cursor,legacy_snapshot,sync_timestamp FROM aitab_lite.notes_state WHERE owner_id=$1 FOR UPDATE',[owner])).rows[0];
}

// All data writers hold the notes_state row before changing synchronized data.
export async function advanceSyncTimestamp(db,owner){
  const row=(await db.query(`UPDATE aitab_lite.notes_state
    SET sync_timestamp=GREATEST(sync_timestamp+1,floor(extract(epoch FROM clock_timestamp())*1000)::bigint)
    WHERE owner_id=$1 RETURNING sync_timestamp`,[owner])).rows[0];
  const timestamp=Number(row.sync_timestamp);
  if(!Number.isSafeInteger(timestamp))throw Object.assign(Error('Sync timestamp exhausted'),{status:409});
  return timestamp;
}
