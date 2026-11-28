// User-scoped APIs used by the signed-in desktop host for app runtime services.
// The app identity always comes from an owned, live app_sessions row; request
// body appId is deliberately ignored. No user records are cached.
import {randomBytes, randomUUID} from 'node:crypto';
import {withClient} from '../db/pg.mjs';
import {verifyRuntimeServiceProof} from './runtime-service-proof.mjs';

const fail = (status, message, code) => Object.assign(new Error(message), {status, code});
const bad = (code, message) => fail(400, message, code);
const PG = (env, impl, fn) => (impl || withClient)(env, fn);
const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const newRecordId = (now) => `${Math.floor(now / 1000).toString(16).padStart(8, '0').slice(-8)}${randomBytes(8).toString('hex')}`;

export function beijingPeriods(value) {
  const d = new Date(value + 8 * 60 * 60 * 1000);
  const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
  const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const monday = new Date(dayStart.getTime() - ((dayStart.getUTCDay()+6)%7)*86400000);
  const fmt = x => `${x.getUTCFullYear()}-${String(x.getUTCMonth()+1).padStart(2,'0')}-${String(x.getUTCDate()).padStart(2,'0')}`;
  return {day: date, week: fmt(monday), month: `${date.slice(0,7)}-01`, all: '1970-01-01'};
}

function parseBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('1001', '参数不合法');
  return body;
}
function validCollection(v) {
  if (typeof v !== 'string' || !v.length) throw bad('1001', 'collection 不合法');
  return v;
}
function validContent(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('1001', 'content 必须是对象');
  const size = jsonBytes(v);
  if (size > 65536) throw bad('1003', '单条内容过大');
  return size;
}
function validateItems(items, max = 100) {
  if (!Array.isArray(items)||!items.length) throw bad('1001', 'items 不合法');
  if (items.length > max) throw bad('1002', '批量条数超限');
  return items;
}

async function context(client, {actorId, body, capability, proof}) {
  if (!actorId) throw fail(401, '未登录', 'AUTH_REQUIRED');
  const {rows} = await client.query(
    `SELECT s.app_id,s.release_id,r.status,r.nickname_auth,
            COALESCE(p.suspended,false) AS suspended,
            (rp.release_id IS NOT NULL) AS is_active
       FROM aitab_lite.app_sessions s
       JOIN aitab_lite.catalog_releases r ON r.release_id=s.release_id AND r.app_id=s.app_id
       JOIN aitab_lite.catalog_apps a ON a.app_id=s.app_id AND a.status='published' AND a.visibility='public'
       JOIN aitab_lite.user_apps u ON u.app_id=s.app_id AND u.owner_id=s.owner_id
       LEFT JOIN aitab_lite.app_publication_state p ON p.app_id=s.app_id
       LEFT JOIN aitab_lite.app_release_pointer rp
         ON rp.app_id=s.app_id AND rp.channel='stable' AND rp.release_id=r.release_id
      WHERE s.id=$1 AND s.owner_id=$2 AND s.app_id=$3 AND s.release_id=$4 AND s.ended_at IS NULL
        AND (NOT EXISTS (SELECT 1 FROM aitab_lite.catalog_products c WHERE c.app_id=s.app_id)
             OR EXISTS (SELECT 1 FROM aitab_lite.access_grants g WHERE g.app_id=s.app_id AND g.owner_id=s.owner_id
                 AND g.source='purchase' AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now())))`,
    [proof.sessionId, actorId, proof.appId, proof.releaseId],
  );
  if (!rows.length) throw fail(403, '运行会话无效', 'SESSION_INVALID');
  const s = rows[0];
  if (s.suspended || body.mode !== 'published' || s.status !== 'published' || !s.is_active) {
    throw fail(403, '运行会话无效', 'SESSION_INVALID');
  }
  if (capability === 'rank' && !s.nickname_auth) throw fail(403, '排行榜未授权', '1005');
  if (capability === 'cloud' || capability === 'ai') {
    const name = capability === 'cloud' ? 'cloud_storage' : 'ai_text';
    const grant = await client.query('SELECT 1 FROM aitab_lite.app_capability_grants WHERE app_id=$1 AND capability=$2', [proof.appId,name]).catch(()=>{throw fail(503,'授权服务暂不可用','2008');});
    if (!grant.rows.length) throw fail(403, capability === 'cloud' ? '云存储未授权' : 'AI 未授权', capability === 'cloud' ? '1006' : 'AI_NOT_ALLOWED');
  }
  return {app_id:proof.appId,release_id:proof.releaseId};
}

function cursorEncode(collection, id) { return Buffer.from(JSON.stringify({v:1,c:collection,i:id})).toString('base64url'); }
function cursorDecode(value) {
  try { const x=JSON.parse(Buffer.from(value,'base64url').toString()); if(x.v!==1 || typeof x.c!=='string' || typeof x.i!=='string') throw 0; return x; }
  catch { throw bad('1001','游标无效，请从首页重查'); }
}

async function cloud(env, impl, actorId, raw, op, now, proof) {
  const body=parseBody(raw);
  return PG(env,impl,async client => {
    const s=await context(client,{actorId,body,capability:'cloud',proof});
    const base=[s.app_id,actorId];
    if(op==='add'||op==='update') {
      const collection=validCollection(body.collection);
      const items=validateItems(body.items);
      if(!items.length) throw bad('1001','items 不能为空');
      for(const item of items) validContent(item?.content);
      if(op==='update') {
        const ids=items.map(x=>x.id);
        if(ids.some(x=>typeof x!=='string'||!x) || new Set(ids).size!==ids.length) throw bad('1001','更新 ID 无效或重复');
      }
      const out=[];let failed=false,unknown=false,collision=false;
      for(const item of items) {
        const id=op==='add'?newRecordId(now()):item.id;
        try {
          const result=op==='add'
            ? await client.query(`INSERT INTO aitab_lite.rt_cloud_records(app_id,user_id,id,collection,content,content_bytes) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT DO NOTHING RETURNING id`,[...base,id,collection,JSON.stringify(item.content),jsonBytes(item.content)])
            : await client.query(`UPDATE aitab_lite.rt_cloud_records SET content=$5::jsonb,content_bytes=$6,updated_at=now() WHERE app_id=$1 AND user_id=$2 AND id=$3 AND collection=$4 RETURNING id`,[...base,id,collection,JSON.stringify(item.content),jsonBytes(item.content)]);
          if(result.rows.length) out.push({id,status:'SUCCESS'});
          else {failed=true;if(op==='add')collision=true;out.push({id,status:'FAILED'});}
        } catch(error) {
          if(['ECONNRESET','ETIMEDOUT','ECONNREFUSED','08000','08003','08006','57P01','57014'].includes(error?.code)) {
            unknown=true;out.push({id:op==='add'?'':id,status:'UNKNOWN'});
          } else {failed=true;out.push({id,status:'FAILED'});}
        }
      }
      const code=unknown?'2004':collision?'2005':failed?'2003':undefined;
      return {ok:true,...(code?{code}:{}),data:out};
    }
    if(op==='remove') {
      const collection=validCollection(body.collection);
      const ids=validateItems(body.ids);
      if(!ids.length||ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length) throw bad('1001','ids 不合法或重复');
      const data=[];
      for(const id of ids) {
        try {
          await client.query('DELETE FROM aitab_lite.rt_cloud_records WHERE app_id=$1 AND user_id=$2 AND collection=$3 AND id=$4',[...base,collection,id]);
          data.push({id,status:'SUCCESS'});
        } catch { data.push({id,status:'FAILED'}); }
      }
      return {ok:true,data};
    }
    if(op==='query') {
      let rows;
      if(Object.hasOwn(body,'ids')) {
        const ids=validateItems(body.ids);
        if(!ids.length||!body.collection) throw bad('1001','ids 查询要求非空 ids 和 collection');
        if(ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length) throw bad('1001','ids 不合法或重复');
        rows=(await client.query(`SELECT id,collection,content FROM aitab_lite.rt_cloud_records WHERE app_id=$1 AND user_id=$2 AND collection=$3 AND id=ANY($4::char(24)[]) ORDER BY id`,[...base,validCollection(body.collection),ids])).rows;
        return {ok:true,data:{items:rows.map(row=>({id:row.id.trim(),collection:row.collection,content:row.content}))}};
      }
      if(body.limit!==undefined&&(!Number.isInteger(body.limit)||body.limit<1)) throw bad('1001','limit 不合法');
      const limit=body.limit??20;
      const cur=body.cursor===undefined?null:cursorDecode(body.cursor);
      const args=[...base];let where='';
      const collection=Object.hasOwn(body,'collection')?validCollection(body.collection):null;
      if(collection){args.push(collection);where=` AND collection=$${args.length}`;}
      if(cur){args.push(cur.c,cur.i);where+=` AND (collection,id)>($${args.length-1},$${args.length})`;}
      args.push(limit+1);
      rows=(await client.query(`SELECT id,collection,content FROM aitab_lite.rt_cloud_records WHERE app_id=$1 AND user_id=$2${where} ORDER BY collection,id LIMIT $${args.length}`,args)).rows;
      const hasMore=rows.length>limit;if(hasMore) rows.pop();
      const last=rows.at(-1);
      return {ok:true,data:{items:rows.map(row=>({id:row.id.trim(),collection:row.collection,content:row.content})),hasMore,...(hasMore&&last?{nextCursor:cursorEncode(last.collection,last.id.trim())}:{})}};
    }
  });
}

async function rank(env, impl, actorId, raw, op, now, proof) {
  const body=parseBody(raw);
  return PG(env,impl,async client=>{
    const s=await context(client,{actorId,body,capability:'rank',proof});
    const board=body.board===undefined?1:body.board;
    if(!Number.isInteger(board)||board<1||board>5) throw bad('1001','board 不合法');
    const periods=beijingPeriods(now());
    if(op==='submit') {
      const score=body.score;if(typeof score!=='number'||!Number.isFinite(score)||Math.abs(score)>1e6) throw bad('1004','分数不合法');
      await client.query('BEGIN');
      try {
        for(const period of ['all','month','week','day']) await client.query(`INSERT INTO aitab_lite.rt_leaderboard_scores(app_id,board,period,period_start,user_id,score) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(app_id,board,period,period_start,user_id) DO UPDATE SET score=GREATEST(aitab_lite.rt_leaderboard_scores.score,EXCLUDED.score), reached_at=CASE WHEN EXCLUDED.score>aitab_lite.rt_leaderboard_scores.score THEN now() ELSE aitab_lite.rt_leaderboard_scores.reached_at END`,[s.app_id,board,period,periods[period],actorId,score]);
        await client.query('COMMIT');
      } catch(e){await client.query('ROLLBACK');throw e;}
      const {rows}=await client.query(`SELECT score FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=$2 AND period='all' AND period_start=$3 AND user_id=$4`,[s.app_id,board,periods.all,actorId]);
      return {ok:true,data:{score:rows[0]?.score}};
    }
    const period=body.period===undefined?'all':body.period;
    if(!['all','month','week','day'].includes(period)) throw bad('1001','period 不合法');
    if(op==='list') {
      const {rows}=await client.query(`SELECT row_number() OVER(ORDER BY x.score DESC,x.reached_at ASC,x.user_id ASC) AS rank,x.score,m.nickname FROM (SELECT user_id,score,reached_at FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=$2 AND period=$3 AND period_start=$4 ORDER BY score DESC,reached_at ASC,user_id ASC LIMIT 100) x LEFT JOIN aitab_lite.members m ON m.id=x.user_id ORDER BY x.score DESC,x.reached_at ASC,x.user_id ASC`,[s.app_id,board,period,periods[period]]);
      return {ok:true,data:{data:rows.map(r=>({rank:Number(r.rank),score:r.score,nickname:r.nickname||null}))}};
    }
    const {rows}=await client.query(`SELECT score,reached_at,user_id FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=$2 AND period=$3 AND period_start=$4 AND user_id=$5`,[s.app_id,board,period,periods[period],actorId]);
    if(!rows.length){const all=await client.query(`SELECT 1 FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=$2 AND period='all' AND period_start=$3 AND user_id=$4`,[s.app_id,board,periods.all,actorId]);return {ok:true,data:{status:all.rows.length?'NO_SCORE':'NOT_PARTICIPATING',rank:null,score:null}};}
    const r=rows[0];const ahead=await client.query(`SELECT count(*)::int AS n FROM (SELECT user_id FROM aitab_lite.rt_leaderboard_scores WHERE app_id=$1 AND board=$2 AND period=$3 AND period_start=$4 AND (score>$5 OR (score=$5 AND (reached_at<$6 OR (reached_at=$6 AND user_id<$7)))) ORDER BY score DESC,reached_at ASC,user_id ASC LIMIT 500) x`,[s.app_id,board,period,periods[period],r.score,r.reached_at,r.user_id]);
    const n=ahead.rows[0].n;return {ok:true,data:n>=500?{status:'OVER_LIMIT',rank:null,score:null}:{status:'EXACT',rank:n+1,score:r.score}};
  });
}

async function generate(env, impl, actorId, raw, now, provider, moderator, proof) {
  const body=parseBody(raw);
  const messages=body.messages;
  if(!Array.isArray(messages)||!messages.length||messages.length>40||messages.some(m=>!m||!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')||messages.reduce((n,m)=>n+m.content.length,0)>12000) throw bad('1001','messages 不合法');
  const maxOutput=Number.isInteger(body.max_output_tokens)?Math.min(body.max_output_tokens,2048):2048;
  if(maxOutput<1) throw bad('1001','max_output_tokens 不合法');
  const temperature=body.temperature===undefined?1:body.temperature;
  if(typeof temperature!=='number'||!Number.isFinite(temperature)||temperature<0||temperature>1.5) throw bad('1001','temperature 不合法');
  const {app_id:appId}=await PG(env,impl,client=>context(client,{actorId,body,capability:'ai',proof}));
  if(typeof provider!=='function'||typeof moderator!=='function') throw fail(503,'AI 提供方未启用','AI_PROVIDER_DISABLED');
  const requestId=randomUUID();
  const moderate=async(text,stage,role)=>{
    let allowed;
    try { allowed=await moderator(text,{stage,role,requestId}); }
    catch { throw fail(503,'内容审核暂不可用','AI_MODERATION_UNAVAILABLE'); }
    if(allowed!==true) throw fail(400,'内容未通过审核','AI_CONTENT_BLOCKED');
  };
  for(const message of messages) await moderate(message.content,message.role==='system'?'system':'input',message.role);
  await PG(env,impl,async client=>{
    const day=beijingPeriods(now()).day;
    const usage=await client.query(`INSERT INTO aitab_lite.rt_ai_usage(user_id,day_bj,n) VALUES($1,$2,1) ON CONFLICT(user_id,day_bj) DO UPDATE SET n=aitab_lite.rt_ai_usage.n+1 WHERE aitab_lite.rt_ai_usage.n<100 RETURNING n`,[actorId,day]);
    if(!usage.rows.length) throw fail(429,'AI 当日次数已用完','AI_QUOTA_EXCEEDED');
  });
  let result;
  try { result=await provider({messages,max_output_tokens:maxOutput,temperature,requestId,appId}); }
  catch { throw fail(503,'AI 服务暂不可用','AI_PROVIDER_UNAVAILABLE'); }
  if(!Array.isArray(result?.choices))throw fail(503,'AI 服务暂不可用','AI_PROVIDER_UNAVAILABLE');
  const choices=[];
  for(const item of result.choices){
    const content=item?.message?.content;
    if(typeof content!=='string'||item.message.role!=='assistant')throw fail(503,'AI 服务暂不可用','AI_PROVIDER_UNAVAILABLE');
    await moderate(content,'output','assistant');
    choices.push({message:{role:'assistant',content}});
  }
  return {ok:true,data:{choices,request_id:requestId}};
}
// Deterministic local-only provider used by tests; production defaults to none.
export function createTestRuntimeModelProvider({choices=[]}={}) {
  return async () => ({choices:structuredClone(choices)});
}


export async function runtimeServicePreAuth(request,{env,limiter,interfaceName,now=Date.now}={}) {
  const body=await request.clone().json().catch(()=>null);
  const proof=verifyRuntimeServiceProof(env,body?.runtimeServiceProof,now());
  const error=(status,code,message)=>Response.json({error:{code,message}},{status,headers:{'Cache-Control':'no-store'}});
  if(request.method.toUpperCase()!=='POST') return error(405,'METHOD_NOT_ALLOWED','请求方法不正确');
  if(!proof) return error(401,'RUNTIME_PROOF_INVALID','运行凭证无效或已过期');
  if(!limiter) return error(503,'RATE_LIMIT_UNAVAILABLE','服务暂不可用');
  let limited;
  try { limited=await limiter.limit({key:`${proof.appId}:${request.method.toUpperCase()}:${interfaceName}`}); }
  catch { return error(503,'RATE_LIMIT_UNAVAILABLE','服务暂不可用'); }
  if(limited?.success===false) return error(429,2009,'调用过于频繁');
  if(limited?.success!==true)return error(503,'RATE_LIMIT_UNAVAILABLE','服务暂不可用');
  return {claims:proof};
}

export function createRuntimeServices({withClientImpl,limiter,now=Date.now,modelProvider,contentModerator}={}) {
  const paths=[['cloud/add','cloud','add'],['cloud/update','cloud','update'],['cloud/query','cloud','query'],['cloud/remove','cloud','remove'],['rank/submit','rank','submit'],['rank/list','rank','list'],['rank/me','rank','me'],['ai/generate','ai','generate']];
  return paths.map(([name,kind,op])=>['POST',`/api/v1/runtime/${name}`,async ctx=>{
    const interfaceName=`${kind}.${op}`;
    try {
      let claims=ctx.runtimeServiceClaims;
      if(!ctx.runtimeRateLimited||!claims) {
        if(!limiter) throw fail(503,'限频服务暂不可用','RATE_LIMIT_UNAVAILABLE');
        const checked=await runtimeServicePreAuth(ctx.request,{env:ctx.env,limiter,interfaceName,now});
        if(checked instanceof Response) return checked;
        claims=checked.claims;
      }
      const body=await ctx.request.json().catch(()=>null);
      const result=kind==='cloud'?await cloud(ctx.env,withClientImpl,ctx.actorId,body,op,now,claims):kind==='rank'?await rank(ctx.env,withClientImpl,ctx.actorId,body,op,now,claims):await generate(ctx.env,withClientImpl,ctx.actorId,body,now,modelProvider,contentModerator,claims);
      return Response.json({data:result},{status:200,headers:{'Cache-Control':'no-store'}});
    } catch(error) {
      const status=Number(error?.status)||500;
      const code=error?.code;
      const safeCode=code!==undefined&&/^\d+$/.test(String(code))?Number(code):code||'REQUEST_REJECTED';
      const message=status>=500?'服务暂不可用':String(error?.message||'请求被拒绝');
      return Response.json({error:{code:safeCode,message}},{status,headers:{'Cache-Control':'no-store'}});
    }
  }]);
}

export const runtimeServiceRoutes=createRuntimeServices;
