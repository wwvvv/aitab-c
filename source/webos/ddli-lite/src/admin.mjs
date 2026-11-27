import bcrypt from 'bcryptjs';
import {randomUUID} from 'node:crypto';
import {sessionHash} from './documents.mjs';
import {validTemplateDesktop} from './template.mjs';
import {createWebsites} from './websites.mjs';
import {createApplications} from './applications.mjs';
import {createWallpapers} from './wallpapers.mjs';
import {parseSiteBasics} from './site-settings.mjs';
const fail=status=>Object.assign(Error('Management request rejected'),{status});
export function createAdmin({pool}) {
 const websites=createWebsites({pool});
 const wallpapers=createWallpapers({pool}),applications=createApplications({pool});
 async function transact(token,operation){
  const digest=sessionHash(token), db=await pool.connect();
  try{
   await db.query('BEGIN');
   const owner=(await db.query('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1',[digest])).rows[0]?.member_id;
   if(!owner)throw fail(401);
   const member=(await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 AND NOT disabled FOR SHARE',[owner])).rows[0];
   if(!member)throw fail(401);
   const active=(await db.query('SELECT member_id FROM aitab_lite.sessions WHERE token_hash=$1 AND NOT revoked AND expires_at>clock_timestamp() FOR SHARE',[digest])).rows[0];
   if(!active)throw fail(401);
   // The predicate above may be evaluated before a lock wait. Recheck after
   // acquiring the lock, including an unlock that did not change the tuple.
   const live=(await db.query('SELECT 1 FROM aitab_lite.sessions WHERE token_hash=$1 AND member_id=$2 AND NOT revoked AND expires_at>clock_timestamp()',[digest,owner])).rowCount;
   if(!live)throw fail(401);
   if(!(await db.query('SELECT member_id FROM aitab_lite.administrators WHERE member_id=$1',[owner])).rowCount)throw fail(403);
   const value=await operation(db,owner);await db.query('COMMIT');return value;
  }catch(error){await db.query('ROLLBACK').catch(()=>{});throw error;}finally{db.release();}
 }
 function password(value){if(typeof value!=='string'||value.length<8||Buffer.byteLength(value)>72||value.includes('\0'))throw fail(400);return value;}
 return {
  apps:(token,params)=>transact(token,db=>applications.list(db,params)),
  saveApp:(token,key,input)=>transact(token,db=>applications.save(db,key,input)),
  deleteApp:(token,key)=>transact(token,db=>applications.remove(db,key)),
  authorize:token=>transact(token,()=>true),
  wallpapers:(token,params)=>transact(token,db=>wallpapers.list(db,params)),
  saveWallpaper:(token,id,input)=>transact(token,db=>wallpapers.save(db,id,input)),
  deleteWallpaper:(token,id)=>transact(token,db=>wallpapers.remove(db,id)),
  websites:(token,params)=>transact(token,db=>websites.list(db,params)),
  saveWebsite:(token,id,input)=>transact(token,db=>websites.save(db,id,input)),
  deleteWebsite:(token,id)=>transact(token,db=>websites.remove(db,id)),
  list:token=>transact(token,async db=>(await db.query('SELECT m.id,m.username,m.nickname,m.disabled,EXISTS(SELECT 1 FROM aitab_lite.administrators a WHERE a.member_id=m.id) AS administrator FROM aitab_lite.members m ORDER BY username LIMIT 500')).rows),
  async create(token,input){
   if(!input||typeof input.username!=='string'||!/^[a-zA-Z0-9_]{3,24}$/.test(input.username)||Object.keys(input).some(k=>!['username','password'].includes(k)))throw fail(400);
   // Hash only after authorization to avoid unauthenticated costly work.
   return transact(token,async db=>{const settings=(await db.query('SELECT default_desktop FROM aitab_lite.site_settings WHERE singleton FOR SHARE')).rows[0];const id=randomUUID();const hash=await bcrypt.hash(password(input.password),12);
    try{await db.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$2)',[id,input.username.toLowerCase(),hash]);}catch(e){if(e.code==='23505')throw fail(409);throw e;}if(settings?.default_desktop)await db.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,'desktop',1,$2)",[id,settings.default_desktop]);return {id,username:input.username.toLowerCase()};});
  },
  deleteUser:(token,id)=>transact(token,async(db,actor)=>{
   if(typeof id!=='string'||!id||id.length>120)throw fail(400);
   if(id===actor)throw fail(403);
   if(!(await db.query('SELECT id FROM aitab_lite.members WHERE id=$1 FOR UPDATE',[id])).rowCount)throw fail(404);
   if((await db.query('SELECT 1 FROM aitab_lite.administrators WHERE member_id=$1',[id])).rowCount)throw fail(403);
   const assetTables=(await db.query("SELECT to_regclass('aitab_lite.assets') IS NOT NULL AS assets,to_regclass('aitab_lite.asset_uploads') IS NOT NULL AS uploads")).rows[0];
   if(assetTables.assets&&(await db.query("SELECT 1 FROM aitab_lite.assets WHERE owner_id=$1 AND status<>'deleted' LIMIT 1",[id])).rowCount)throw fail(409);
   if(assetTables.uploads&&(await db.query('SELECT 1 FROM aitab_lite.asset_uploads WHERE owner_id=$1 LIMIT 1',[id])).rowCount)throw fail(409);
   for(const table of ['ai_runs','ai_conversations','ai_accounts','notes_receipts','notes_v2','notes_state','history_receipts','history_snapshots','reader_books','app_center_ratings','app_center_acquisitions','documents']){
    await db.query('DELETE FROM aitab_lite.'+table+' WHERE owner_id=$1',[id]);
   }
   await db.query('DELETE FROM aitab_lite.sessions WHERE member_id=$1',[id]);
   await db.query('DELETE FROM aitab_lite.members WHERE id=$1',[id]);
   return {id};
  }),
  setDisabled:(token,id,disabled)=>transact(token,async(db,actor)=>{
   if(typeof disabled!=='boolean'||typeof id!=='string'||id===actor)throw fail(400);
   if((await db.query('SELECT 1 FROM aitab_lite.administrators WHERE member_id=$1',[id])).rowCount)throw fail(403);
   if(!(await db.query('UPDATE aitab_lite.members SET disabled=$2 WHERE id=$1 RETURNING id',[id,disabled])).rowCount)throw fail(404);
   if(disabled)await db.query('UPDATE aitab_lite.sessions SET revoked=true WHERE member_id=$1',[id]);return {id,disabled};
  }),
  resetPassword:(token,id,value)=>transact(token,async(db,actor)=>{
   if(typeof id!=='string'||id===actor)throw fail(400);
   if((await db.query('SELECT 1 FROM aitab_lite.administrators WHERE member_id=$1',[id])).rowCount)throw fail(403);
   const hash=await bcrypt.hash(password(value),12);
   if(!(await db.query('UPDATE aitab_lite.members SET password_hash=$2 WHERE id=$1 RETURNING id',[id,hash])).rowCount)throw fail(404);
   await db.query('UPDATE aitab_lite.sessions SET revoked=true WHERE member_id=$1',[id]);return {id};
  }),
  settings:token=>transact(token,async db=>(await db.query('SELECT registration_open,default_desktop,revision,site_basics FROM aitab_lite.site_settings WHERE singleton')).rows[0]),
  saveSettings:(token,input)=>transact(token,async db=>{
   if(!input||!Number.isSafeInteger(input.expectedRevision)||Object.keys(input).some(k=>!['expectedRevision','registrationOpen','defaultDesktop','siteBasics'].includes(k)))throw fail(400);
   if(input.registrationOpen!==undefined&&typeof input.registrationOpen!=='boolean'||input.defaultDesktop!==undefined&&input.defaultDesktop!==null&&!validTemplateDesktop(input.defaultDesktop))throw fail(400);
   const basics=Object.hasOwn(input,'siteBasics')?parseSiteBasics(input.siteBasics):null;
   const result=await db.query('UPDATE aitab_lite.site_settings SET registration_open=COALESCE($2,registration_open),default_desktop=CASE WHEN $4::boolean THEN $3::jsonb ELSE default_desktop END,site_basics=COALESCE($5::jsonb,site_basics),revision=revision+1 WHERE singleton AND revision=$1 RETURNING revision',[input.expectedRevision,input.registrationOpen??null,input.defaultDesktop==null?null:JSON.stringify(input.defaultDesktop),Object.hasOwn(input,'defaultDesktop'),basics===null?null:JSON.stringify(basics)]);
   if(!result.rowCount)throw fail(409);return result.rows[0];
  }),
 };
}

