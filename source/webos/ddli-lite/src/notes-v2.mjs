import {notesSyncPage,NOTES_PAGE_ROWS} from './notes-v2-page.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {createSessionTransaction} from './documents.mjs';
import {parseNotesPush,parseNotesSync} from './notes-v2-protocol.mjs';
import {mergeNote} from './notes-v2-merge.mjs';
import {lockNotesState as lock,advanceSyncTimestamp} from './notes-v2-state.mjs';

const reject=status=>{throw Object.assign(Error('Notes request rejected'),{status});};
// All operations serialize on the per-owner row. A cursor cannot be observed
// before its writes commit, unlike independent sequence numbers / wall clocks.
export function createNotesV2(pool,{clock=Date.now}={}) {
  const transaction=createSessionTransaction(pool);
  async function get(db,owner,id){return (await db.query('SELECT document FROM aitab_lite.notes_v2 WHERE owner_id=$1 AND note_id=$2',[owner,id])).rows[0]?.document||null;}
  return {
    sync(token,input){
      const query=parseNotesSync(input);
      return transaction(token,async(db,owner)=>{
        const state=await lock(db,owner),cursor=Number(state.cursor);
        if(query.probe)return {empty:!state.enabled};
        if(query.since>cursor)reject(409); // stale/restored cursor: never silently skip
        const rows=(await db.query('SELECT cursor,document FROM aitab_lite.notes_v2 WHERE owner_id=$1 AND cursor>$2 ORDER BY cursor,note_id LIMIT $3',[owner,query.since,NOTES_PAGE_ROWS+1])).rows;
        return notesSyncPage(rows,query.since,cursor);
      });
    },
    push(token,input){
      const batch=parseNotesPush(input);
      return transaction(token,async(db,owner)=>{
        const state=await lock(db,owner);let cursor=Number(state.cursor);
        const now=clock();if(!Number.isSafeInteger(now)||now<1)throw Error('Invalid server time');
        async function put(note){
          if(!Number.isSafeInteger(++cursor))reject(409);
          await db.query(`INSERT INTO aitab_lite.notes_v2(owner_id,note_id,cursor,document)
            VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(owner_id,note_id)
            DO UPDATE SET cursor=EXCLUDED.cursor,document=EXCLUDED.document`,[owner,note.id,cursor,JSON.stringify(note)]);
        }
        if(!state.enabled){
          const legacy=(await db.query("SELECT document FROM aitab_lite.documents WHERE owner_id=$1 AND kind='apps' FOR UPDATE",[owner])).rows[0]?.document;
          // Preserve exact original JSON as an immutable recovery snapshot. Seed
          // from the locked server snapshot, not the potentially stale browser.
          for(const note of legacy?.notes||[]){
            const item=parseNotesPush({deviceId:'legacy-migration',notes:[{action:'add',id:note.id,
              title:note.title,content:note.content,fixed:note.fixed,ct:Math.max(1,Math.floor(note.ct)),
              version:0,clientSeq:1,conflictOf:null}]}).notes[0];
            await put(mergeNote(null,item,{deviceId:'legacy-migration',now,newId:randomUUID}).changes[0]);
          }
          await db.query('UPDATE aitab_lite.notes_state SET enabled=true,legacy_snapshot=$2::jsonb WHERE owner_id=$1',[owner,JSON.stringify(legacy||null)]);
        }
        const results=[];
        for(const item of batch.notes){
          const hash=createHash('sha256').update(JSON.stringify(item)).digest('hex');
          const receipt=(await db.query(`SELECT request_hash,result FROM aitab_lite.notes_receipts
            WHERE owner_id=$1 AND device_id=$2 AND note_id=$3 AND client_seq=$4`,[owner,batch.deviceId,item.id,item.clientSeq])).rows[0];
          if(receipt){if(receipt.request_hash!==hash)reject(409);results.push(receipt.result);continue;}
          const last=(await db.query(`SELECT client_seq,action,result FROM aitab_lite.notes_receipts
            WHERE owner_id=$1 AND device_id=$2 AND note_id=$3 ORDER BY client_seq DESC LIMIT 1`,[owner,batch.deviceId,item.id])).rows[0];
          if(last&&Number(last.client_seq)>=item.clientSeq)reject(409);
          const current=await get(db,owner,item.id);
          const legacyDelete=item.action==='delete'&&item.version===0&&last?.action==='add'&&
            last.result.status==='ok'&&last.result.version===current?.version&&Number(last.client_seq)+1===item.clientSeq;
          let replicaId;
          do{replicaId=randomUUID();}while(await get(db,owner,replicaId));
          const {changes,result}=mergeNote(current,item,{deviceId:batch.deviceId,now,newId:()=>replicaId,legacyDelete});
          for(const note of changes)await put(note);
          await db.query(`INSERT INTO aitab_lite.notes_receipts(owner_id,device_id,note_id,client_seq,request_hash,action,result)
            VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,[owner,batch.deviceId,item.id,item.clientSeq,hash,item.action,JSON.stringify(result)]);
          results.push(result);
        }
        await db.query('UPDATE aitab_lite.notes_state SET cursor=$2 WHERE owner_id=$1',[owner,cursor]);
        if(!state.enabled||cursor!==Number(state.cursor))await advanceSyncTimestamp(db,owner);
        return {results};
      });
    },
  };
}
