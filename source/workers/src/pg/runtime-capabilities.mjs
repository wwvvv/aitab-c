import {withClient, transaction} from '../db/pg.mjs';

const run=(env,fn,withClientImpl)=> (withClientImpl||withClient)(env,fn);
const CAPABILITIES=['cloud_storage','ai_text'];
const reject=(status,message,code)=>Object.assign(new Error(message),{status,code});
const unavailable=()=>reject(503,'服务暂不可用','DB_UNAVAILABLE');

function parseInput(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!CAPABILITIES.includes(k))||
      CAPABILITIES.some(k=>typeof value[k]!=='boolean')) {
    throw reject(400,'能力配置参数不正确','BAD_INPUT');
  }
  return value;
}

export async function getAppCapabilities(env,{appId,withClientImpl}) {
  if(typeof appId!=='string'||!appId) throw reject(400,'缺少 appId','BAD_INPUT');
  return run(env,async client=>{
    const app=await client.query('SELECT 1 FROM aitab_lite.catalog_apps WHERE app_id=$1',[appId]);
    if(!app.rows.length) throw reject(404,'应用不存在','APP_NOT_FOUND');
    const {rows}=await client.query('SELECT capability FROM aitab_lite.app_capability_grants WHERE app_id=$1',[appId]);
    const enabled=new Set(rows.map(x=>x.capability));
    return {appId,capabilities:Object.fromEntries(CAPABILITIES.map(name=>[name,enabled.has(name)]))};
  },withClientImpl).catch(error=>{if(error?.status)throw error;throw unavailable();});
}

export async function setAppCapabilities(env,{appId,capabilities,actor,requestId,withClientImpl}) {
  if(typeof appId!=='string'||!appId) throw reject(400,'缺少 appId','BAD_INPUT');
  const input=parseInput(capabilities);
  if(!actor?.id) throw reject(401,'未登录','AUTH_REQUIRED');
  return run(env,client=>transaction(client,async tx=>{
    const app=await tx.query('SELECT 1 FROM aitab_lite.catalog_apps WHERE app_id=$1 FOR UPDATE',[appId]);
    if(!app.rows.length) throw reject(404,'应用不存在','APP_NOT_FOUND');
    for(const capability of CAPABILITIES) {
      if(input[capability]) {
        await tx.query(`INSERT INTO aitab_lite.app_capability_grants(app_id,capability,granted_by) VALUES($1,$2,$3) ON CONFLICT(app_id,capability) DO UPDATE SET granted_by=EXCLUDED.granted_by,granted_at=now()`,[appId,capability,actor.id]);
      } else {
        await tx.query('DELETE FROM aitab_lite.app_capability_grants WHERE app_id=$1 AND capability=$2',[appId,capability]);
      }
    }
    await tx.query(`INSERT INTO aitab_lite.audit_events(actor_id,actor_role,action,resource_type,resource_id,request_id,result,detail) VALUES($1,$2,'admin.app.capabilities','app',$3,$4,'allow',$5::jsonb)`,[actor.id,(actor.roles||[]).join(','),appId,requestId||null,JSON.stringify({capabilities:input})]);
    return {appId,capabilities:input};
  }),withClientImpl).catch(error=>{if(error?.status)throw error;throw unavailable();});
}
