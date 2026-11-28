import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {runtimeResponse} from '../source/workers/src/runtime/response.mjs';
import {readPublicPackage} from '../source/workers/src/runtime/published.mjs';
import {privateDelivery} from '../source/workers/src/runtime/private-delivery.mjs';
import {createPgApi} from '../source/workers/src/pg/router.mjs';
import {createPrivateLaunch} from '../source/workers/src/pg/private-runtime.mjs';
import {buildZip, manifest} from './p8-package.mjs';
import {withClient} from '../source/workers/src/db/pg.mjs';
import {createCandidate, uploadPackage, submitForReview, decideReview, publishRelease, activeRelease, createPreviewTicket, consumePreviewTicket} from '../source/workers/src/pg/publication.mjs';

const url=new URL(process.env.AITAB_DRAFT_TEST_DATABASE_URL);
if(url.hostname!=='127.0.0.1'||url.pathname!=='/aitab_s6_draftcheck') throw Error('Dedicated local S6 database required');
const workerRequire=createRequire(new URL('../source/workers/package.json',import.meta.url));
const {Miniflare,convertV4MiniflareOptions}=createRequire(workerRequire.resolve('wrangler/package.json'))('miniflare');
const workingDir=fileURLToPath(new URL('../artifacts/s6-test-cache/',import.meta.url));
mkdirSync(workingDir,{recursive:true});
process.chdir(workingDir);
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'fixture',modules:true,script:'export default {}',compatibilityDate:'2026-11-13',r2Buckets:['PRIVATE_FILES']}],host:'127.0.0.1',port:0}));
try {
  const bucket=await mf.getR2Bucket('PRIVATE_FILES');
  const env={HYPERDRIVE_DIRECT:{connectionString:url.href},PRIVATE_FILES:bucket,APP_ORIGIN:'http://127.0.0.1:19287',APP_RUNTIME_DOMAIN:'http://127.0.0.1:19288'};
  const actorId=randomUUID(), reviewerId=randomUUID(), appId=`fixture.${randomUUID()}`,version='1.0.0';
  await withClient(env,async c=>{
    await c.query('INSERT INTO aitab_lite.members(id) VALUES ($1),($2)',[actorId,reviewerId]);
    await c.query("INSERT INTO aitab_lite.catalog_apps(app_id,name,kind,developer_id,visibility,status) VALUES($1,'Fixture','app',$2,'private','draft')",[appId,actorId]);
  });
  const {releaseId}=await createCandidate(env,{actorId,input:{appId,version}});
  const html='<title>Local publication fixture</title>';
  const buffer=buildZip([{name:'aitab.manifest.json',data:manifest({appId,kind:'app',version,devices:{desktop:'window'}})},{name:'index.html',data:html}]);
  await uploadPackage(env,{actorId,releaseId,buffer,requestId:randomUUID()});
  const {rows:[{extracted_prefix}]}=await withClient(env,c=>c.query('SELECT extracted_prefix FROM aitab_lite.catalog_releases WHERE release_id=$1',[releaseId]));
  assert.equal(await (await bucket.get(`${extracted_prefix}index.html`)).text(),html);
  await assert.rejects(createPreviewTicket(env,{actorId:reviewerId,releaseId}),{status:404});
  const ticket=await createPreviewTicket(env,{actorId,releaseId});
  await assert.rejects(consumePreviewTicket(env,{actorId:reviewerId,ticketId:ticket.ticketId,secret:ticket.secret}),{status:403});
  const preview=await consumePreviewTicket(env,{actorId,ticketId:ticket.ticketId,secret:ticket.secret});
  const previewPath=new URL(preview.entryUrl).pathname;
  assert.equal(await new Response((await readPublicPackage(env,previewPath)).body).text(),html);
  await assert.rejects(consumePreviewTicket(env,{actorId,ticketId:ticket.ticketId,secret:ticket.secret}),{status:403});
  const liveKey=`apps/${appId}/${version}/index.html`;
  assert.equal(await bucket.get(liveKey),null);
  await assert.rejects(publishRelease(env,{actorId:reviewerId,releaseId}),{status:409});
  await submitForReview(env,{actorId,releaseId});
  await decideReview(env,{reviewerId,releaseId,input:{decision:'approve',deviceEvidence:[{device:'desktop',passed:true}],checklist:{1:true,2:true,3:true,4:true,6:true,7:true,8:true}}});
  await publishRelease(env,{actorId:reviewerId,releaseId});
  assert.equal(await readPublicPackage(env,previewPath),null);
  assert.equal(await (await bucket.get(liveKey)).text(),html);
  assert.equal((await activeRelease(env,{appId})).release.releaseId,releaseId);
  const fixed=() => runtimeResponse(new Request(`${env.APP_RUNTIME_DOMAIN}/${appId}/${version}/`,{headers:{'Sec-Fetch-Dest':'iframe'}}),env,path=>readPublicPackage(env,path));
  assert.equal((await fixed()).status,404);
  const visibility = value => withClient(env,c=>c.query('UPDATE aitab_lite.catalog_apps SET visibility=$2 WHERE app_id=$1',[appId,value]));
  await visibility('public');
  const publicPage=await fixed(); assert.equal(publicPage.status,200); assert.equal(await publicPage.text(),html);
  await visibility('invitation'); assert.equal((await fixed()).status,404);
  console.log('Published bytes: fixed address private 404, public 200 with approved HTML, invitation 404 after visibility change.');
  // Exercise real HTTP handlers, not a caller-supplied owner ID. Two members
  // have independently issued grants; one member's URL alone is not authority.
  Object.assign(env,{APP_ORIGIN:'https://web.aitab.test',APP_RUNTIME_DOMAIN:'https://app.aitab.test',CORS_USER_ORIGINS:['https://web.aitab.test']});
  const api=createPgApi({env,csrfSecret:randomBytes(32).toString('hex')});
  async function memberGrant() {
    const id=randomUUID(),token=randomBytes(32).toString('base64url'),grantId=randomUUID();
    await withClient(env,async c=>{
      await c.query('INSERT INTO aitab_lite.members(id) VALUES($1)',[id]);
      await c.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at,revoked) VALUES($1,$2,now()+interval '1 hour',false)",[createHash('sha256').update(token).digest('hex'),id]);
      await c.query("INSERT INTO aitab_lite.user_apps(owner_id,app_id,source) VALUES($1,$2,'free')",[id,appId]);
      await c.query("INSERT INTO aitab_lite.access_grants(id,owner_id,app_id,source) VALUES($1,$2,$3,'invitation')",[grantId,id,appId]);
    });
    const headers={Cookie:`__Host-aitab_session=${token}`,Origin:env.APP_ORIGIN,'Sec-Fetch-Site':'same-origin'};
    const session=await api(new Request(env.APP_ORIGIN+'/api/v1/auth/session',{headers}));
    assert.equal(session.status,200);
    const {data:{csrfToken}}=await session.json();
    const launch=await api(new Request(env.APP_ORIGIN+'/api/v1/runtime/private-launch',{method:'POST',headers:{...headers,'X-CSRF-Token':csrfToken,'Content-Type':'application/json'},body:JSON.stringify({appId,version})}));
    assert.equal(launch.status,403);assert.equal((await launch.json()).error.code,'PRIVATE_RUNTIME_CLOSED');
    // Keep exercising the isolated authority contract, not a public HTTP switch.
    const data=await createPrivateLaunch(env,{actorId:id,sessionToken:token,appId,version});
    const exchanged=await privateDelivery(new Request(data.bootstrapUrl,{method:'POST',headers:{Origin:env.APP_ORIGIN,'Sec-Fetch-Dest':'iframe'},body:new URLSearchParams({launchId:data.launchId,bootstrapSecret:data.bootstrapSecret})}),env);
    assert.equal(exchanged.status,303);
    const cookie=exchanged.headers.get('Set-Cookie');
    assert.match(cookie,/; Secure; HttpOnly; SameSite=None; Partitioned;/);
    return {url:new URL(exchanged.headers.get('Location'),env.APP_RUNTIME_DOMAIN),cookie:cookie.split(';')[0],grantId,id,launchId:data.launchId};
  }
  const a=await memberGrant(),b=await memberGrant();
  const read=(url,cookie)=>privateDelivery(new Request(url,{headers:{Cookie:cookie,'Sec-Fetch-Dest':'iframe'}}),env);
  const ok=await read(a.url,a.cookie);assert.equal(ok.status,200);assert.equal(await ok.text(),html);
  assert.equal(ok.headers.get('Cache-Control'),'private, no-store');
  for(const [url,cookie] of [[a.url,b.cookie],[a.url,''],[a.url.href.replace(appId,'another.app'),a.cookie],[a.url.href.replace('/1.0.0/','/2.0.0/'),a.cookie]]){
    const denied=await read(url,cookie);assert.equal(denied.status,403);assert.equal(denied.headers.get('Cache-Control'),'private, no-store');
  }
  await withClient(env,c=>c.query('UPDATE aitab_lite.access_grants SET revoked_at=now() WHERE id=$1',[a.grantId]));
  assert.equal((await read(a.url,a.cookie)).status,403);
  await withClient(env,c=>c.query("UPDATE aitab_lite.private_launches SET expires_at=now()-interval '1 second' WHERE launch_hash=$1",[createHash('sha256').update(b.launchId).digest('hex')]));
  assert.equal((await read(b.url,b.cookie)).status,403);
  console.log('Private HTTP handlers: owner 200; missing cookie, another user, app, version and revoked invitation all 403; private no-store.');
} finally { await mf.dispose(); }
