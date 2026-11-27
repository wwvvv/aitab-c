import {createHash} from 'node:crypto';

export const fail=(status,message='请求被拒绝')=>Object.assign(new Error(message),{status});
export function tokenHash(token){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43,128}$/.test(token))throw fail(401);
 return createHash('sha256').update(token).digest('hex');
}
const live=`s.token_hash=? AND s.revoked=0 AND m.disabled=0 AND s.expires_at>CAST(unixepoch('subsec')*1000 AS INTEGER)`;
export async function session(db,token,{admin=false}={}){
 const hash=tokenHash(token);
 const row=await db.prepare(`SELECT m.id,m.username,m.nickname,m.email,s.expires_at,EXISTS(SELECT 1 FROM administrators a WHERE a.member_id=m.id) AS administrator FROM sessions s JOIN members m ON m.id=s.member_id WHERE ${live}`).bind(hash).first();
 if(!row)throw fail(401);
 if(admin&&!row.administrator)throw fail(403);
 return {...row,administrator:Boolean(row.administrator),tokenHash:hash,expiresAt:row.expires_at};
}
export async function guardedBatch(db,token,statements,{admin=false}={}){
 const actor=await session(db,token,{admin});
 const guard=db.prepare(`INSERT INTO request_guards(valid) SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM sessions s JOIN members m ON m.id=s.member_id WHERE ${live}${admin?' AND EXISTS(SELECT 1 FROM administrators a WHERE a.member_id=m.id)':''})`).bind(actor.tokenHash);
 try{return (await db.batch([guard,...statements])).slice(1);}
 catch(error){
  if(String(error?.message).includes('request_guards')||String(error?.message).includes('valid=1')){
   await session(db,token,{admin});
   throw fail(401);
  }
  throw error;
 }
}
