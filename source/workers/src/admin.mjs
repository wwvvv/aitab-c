import bcrypt from 'bcryptjs';
import {randomUUID} from 'node:crypto';
import {validTemplateDesktop} from '../../webos/ddli-lite/src/template.mjs';
import {session,guardedBatch} from './security.mjs';
import {passwordInput} from './auth.mjs';
import {parseSiteBasics} from './site-settings.mjs';

const fail=status=>Object.assign(Error('Management request rejected'),{status});
const changed=result=>result.meta.changes;
const duplicate=error=>/UNIQUE constraint failed: members\.username/i.test(String(error));
export function createAdmin({db,catalogs}){
 const guard=(token,statements)=>guardedBatch(db,token,statements,{admin:true});
 async function actor(token){return session(db,token,{admin:true});}
 async function targetFailure(id){
  const row=await db.prepare('SELECT EXISTS(SELECT 1 FROM members WHERE id=?) AS present, EXISTS(SELECT 1 FROM administrators WHERE member_id=?) AS administrator, EXISTS(SELECT 1 FROM assets WHERE owner_id=? AND status<>\'deleted\') OR EXISTS(SELECT 1 FROM asset_uploads WHERE owner_id=?) OR EXISTS(SELECT 1 FROM reader_books WHERE owner_id=?) OR EXISTS(SELECT 1 FROM gallery_photos WHERE owner_id=?) AS files').bind(id,id,id,id,id,id).first();
  if(row.administrator)throw fail(403);
  if(!row.present)throw fail(404);
  if(row.files)throw fail(409);
  throw fail(409);
 }
 const validId=id=>typeof id==='string'&&id.length>0&&id.length<=120;
 const admin={
  ...catalogs.admin,
  async authorize(token){await guard(token,[]);return true;},
  async list(token){
   const [result]=await guard(token,[db.prepare('SELECT m.id,m.username,m.nickname,m.disabled,EXISTS(SELECT 1 FROM administrators a WHERE a.member_id=m.id) AS administrator FROM members m ORDER BY username LIMIT 500')]);
   return result.results.map(row=>({...row,disabled:!!row.disabled,administrator:!!row.administrator}));
  },
  async create(token,input){
   if(!input||typeof input.username!=='string'||!/^[a-zA-Z0-9_]{3,24}$/.test(input.username)||Object.keys(input).some(k=>!['username','password'].includes(k)))throw fail(400);
   await actor(token);
   const password=passwordInput(input.password,8),username=input.username.toLowerCase(),id=randomUUID(),hash=await bcrypt.hash(password,12);
   try{await guard(token,[
    db.prepare('INSERT INTO members(id,username,password_hash,nickname,created_at) VALUES(?,?,?,?,?)').bind(id,username,hash,username,Date.now()),
    db.prepare("INSERT INTO documents(owner_id,kind,revision,document,updated_at) SELECT ?, 'desktop', 1, default_desktop, ? FROM site_settings WHERE singleton=1 AND default_desktop IS NOT NULL").bind(id,Date.now()),
   ]);}catch(error){if(duplicate(error))throw fail(409);throw error;}
   return {id,username};
  },
  async deleteUser(token,id){
   if(!validId(id))throw fail(400);
   const owner=await actor(token);if(id===owner.id)throw fail(403);
   const [result]=await guard(token,[db.prepare(`DELETE FROM members WHERE id=?
    AND NOT EXISTS (SELECT 1 FROM administrators WHERE member_id=members.id)
    AND NOT EXISTS (SELECT 1 FROM assets WHERE owner_id=members.id AND status<>'deleted')
    AND NOT EXISTS (SELECT 1 FROM asset_uploads WHERE owner_id=members.id)
    AND NOT EXISTS (SELECT 1 FROM reader_books WHERE owner_id=members.id)
    AND NOT EXISTS (SELECT 1 FROM gallery_photos WHERE owner_id=members.id)`).bind(id)]);
   if(!changed(result))await targetFailure(id);
   return {id};
  },
  async setDisabled(token,id,disabled){
   if(!validId(id)||typeof disabled!=='boolean')throw fail(400);
   const owner=await actor(token);if(id===owner.id)throw fail(400);
   const [result]=await guard(token,[
    db.prepare('UPDATE members SET disabled=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM administrators WHERE member_id=members.id)').bind(disabled?1:0,id),
    db.prepare('UPDATE sessions SET revoked=1 WHERE member_id=? AND ?=1 AND EXISTS (SELECT 1 FROM members WHERE id=? AND disabled=1 AND NOT EXISTS (SELECT 1 FROM administrators WHERE member_id=members.id))').bind(id,disabled?1:0,id),
   ]);
   if(!changed(result))await targetFailure(id);
   return {id,disabled};
  },
  async resetPassword(token,id,value){
   if(!validId(id))throw fail(400);
   const owner=await actor(token);if(id===owner.id)throw fail(400);
   const hash=await bcrypt.hash(passwordInput(value,8),12);
   const [result]=await guard(token,[
    db.prepare('UPDATE members SET password_hash=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM administrators WHERE member_id=members.id)').bind(hash,id),
    db.prepare('UPDATE sessions SET revoked=1 WHERE member_id=? AND EXISTS (SELECT 1 FROM members WHERE id=? AND password_hash=? AND NOT EXISTS (SELECT 1 FROM administrators WHERE member_id=members.id))').bind(id,id,hash),
   ]);
   if(!changed(result))await targetFailure(id);
   return {id};
  },
  async settings(token){
   const [result]=await guard(token,[db.prepare('SELECT registration_open,default_desktop,revision,site_basics FROM site_settings WHERE singleton=1')]);
   const row=result.results[0];
   return {...row,registration_open:!!row.registration_open,default_desktop:row.default_desktop===null?null:JSON.parse(row.default_desktop),site_basics:JSON.parse(row.site_basics)};
  },
  async saveSettings(token,input){
   if(!input||!Number.isSafeInteger(input.expectedRevision)||Object.keys(input).some(k=>!['expectedRevision','registrationOpen','defaultDesktop','siteBasics'].includes(k)))throw fail(400);
   if(input.registrationOpen!==undefined&&typeof input.registrationOpen!=='boolean'||input.defaultDesktop!==undefined&&input.defaultDesktop!==null&&!validTemplateDesktop(input.defaultDesktop))throw fail(400);
   const basics=Object.hasOwn(input,'siteBasics')?parseSiteBasics(input.siteBasics):null;
   const [result]=await guard(token,[db.prepare(`UPDATE site_settings SET registration_open=COALESCE(?,registration_open),
    default_desktop=CASE WHEN ? THEN ? ELSE default_desktop END,site_basics=COALESCE(?,site_basics),revision=revision+1
    WHERE singleton=1 AND revision=? RETURNING revision`).bind(input.registrationOpen===undefined?null:Number(input.registrationOpen),Object.hasOwn(input,'defaultDesktop')?1:0,input.defaultDesktop==null?null:JSON.stringify(input.defaultDesktop),basics===null?null:JSON.stringify(basics),input.expectedRevision)]);
   if(!result.results.length)throw fail(409);
   return result.results[0];
  },
 };
 return admin;
}
