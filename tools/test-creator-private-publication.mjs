import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {buildZip, manifest} from './p8-package.mjs';
import {withClient} from '../source/workers/src/db/pg.mjs';
import {createCandidate, uploadPackage, submitForReview, decideReview, publishRelease, activeRelease} from '../source/workers/src/pg/publication.mjs';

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
  const env={HYPERDRIVE_DIRECT:{connectionString:url.href},PRIVATE_FILES:bucket};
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
  const liveKey=`apps/${appId}/${version}/index.html`;
  assert.equal(await bucket.get(liveKey),null);
  await assert.rejects(publishRelease(env,{actorId:reviewerId,releaseId}),{status:409});
  await submitForReview(env,{actorId,releaseId});
  await decideReview(env,{reviewerId,releaseId,input:{decision:'approve',deviceEvidence:[{device:'desktop',passed:true}],checklist:{1:true,2:true,3:true,4:true,6:true,7:true,8:true}}});
  await publishRelease(env,{actorId:reviewerId,releaseId});
  assert.equal(await (await bucket.get(liveKey)).text(),html);
  assert.equal((await activeRelease(env,{appId})).release.releaseId,releaseId);
  console.log('Local R2 and PostgreSQL: private preview readable, unpublished prefix absent, premature publication denied, approval promoted exact file and pointer.');
} finally { await mf.dispose(); }
