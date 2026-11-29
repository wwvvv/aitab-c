import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../../source/workers/src/security/argon2.mjs';
import {buildZip} from '../p8-package.mjs';
import {readZipDirectory,readZipEntry} from '../../source/workers/src/packages/zip.mjs';
import {createCandidate,uploadPackage,submitForReview,decideReview,publishRelease} from '../../source/workers/src/pg/publication.mjs';

const require=createRequire(new URL('../../source/workers/package.json',import.meta.url));
const dir='/work/runtime/local-preview';
const url = new URL(JSON.parse(await readFile(`${dir}/wrangler.local.jsonc`)).hyperdrive[0].localConnectionString);
if(url.protocol!=='postgresql:'||url.host!=='postgres:5432'||url.pathname!=='/aitab_local_preview') throw Error('Dedicated local preview database required');
const client=new (require('pg').Client)({connectionString:url.href});
await client.connect();
const actorId='local-preview-creator',reviewerId='local-preview-reviewer',appId='example.counter',version='1.0.1';
const email=process.env.AITAB_LOCAL_REVIEWER_EMAIL;
const proxy=await require('wrangler').getPlatformProxy({configPath:`${dir}/wrangler.local.jsonc`,persist:{path:`${dir}/state/v3`},remoteBindings:false});
try {
  await client.query('BEGIN');
  for(const [id,name,key] of [['local-preview-user','preview_user','PREVIEW_USER_PASSWORD'],[actorId,'preview_creator','PREVIEW_CREATOR_PASSWORD']]) {
    await client.query('INSERT INTO aitab_lite.members(id,username,nickname,password_hash) VALUES($1,$2,$2,$3) ON CONFLICT(id) DO UPDATE SET username=excluded.username WHERE members.username IS DISTINCT FROM excluded.username',[id,name,await hashPassword(process.env[key])]);
  }
  await client.query('INSERT INTO aitab_lite.members(id,email,nickname) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[reviewerId,email,'本地审核员']);
  await client.query("INSERT INTO aitab_lite.admin_roles(member_id,role) VALUES($1,'app_reviewer') ON CONFLICT DO NOTHING",[reviewerId]);
  await client.query("INSERT INTO aitab_lite.members(id,email,nickname) VALUES('local-preview-platform-admin',$1,'本地平台管理员') ON CONFLICT(id) DO NOTHING",[process.env.AITAB_LOCAL_ADMIN_EMAIL]);
  await client.query("INSERT INTO aitab_lite.admin_roles(member_id,role) VALUES('local-preview-platform-admin','platform_admin') ON CONFLICT DO NOTHING");
  // Only this new local database receives a signable fixture; draft-0 stays immutable.
  await client.query("UPDATE aitab_lite.creator_agreement_version SET active=false WHERE version='draft-0' AND active");
  await client.query("INSERT INTO aitab_lite.creator_agreement_version(version,content,active) VALUES('preview-local','本地预览测试协议，仅供此测试库使用。',true) ON CONFLICT(version) DO NOTHING");
  await client.query("INSERT INTO aitab_lite.creator_qualification(member_id,signed_version,signed_sha256,signed_at) SELECT $1,version,sha256,now() FROM aitab_lite.creator_agreement_version WHERE version='preview-local' ON CONFLICT DO NOTHING",[actorId]);
  await client.query("INSERT INTO aitab_lite.catalog_apps(app_id,kind,name,summary,developer_id,status,visibility) VALUES($1,'app','计数器','示例计数器',$2,'draft','public') ON CONFLICT DO NOTHING",[appId,actorId]);
  await client.query('COMMIT');
  const env={...proxy.env,HYPERDRIVE_DIRECT:{connectionString:url.href}};
  const original=await readFile('/work/artifacts/local-preview-web/public/creator/guide/counter.zip');
  const files=readZipDirectory(original).files.map(entry=>({name:entry.name,data:readZipEntry(original,entry)}));
  for(const v of [version,'1.0.2']) {
    // The second candidate gives reviewers a queue item. Never undo a human decision on restart.
    const {rows:[existing]}=await client.query('SELECT release_id AS "releaseId", status, artifact_hash AS "artifactHash" FROM aitab_lite.catalog_releases WHERE app_id=$1 AND version=$2 AND channel=$3',[appId,v,'stable']);
    const release=existing || await createCandidate(env,{actorId,input:{appId,version:v}});
    const {releaseId}=release;
    if(release.status==='candidate') {
      if(!release.artifactHash) {
        const buffer=buildZip(files.map(f=> f.name==='aitab.manifest.json'?{...f,data:JSON.stringify({...JSON.parse(f.data),version:v,kind:'app'})}:f));
        await uploadPackage(env,{actorId,releaseId,buffer,requestId:randomUUID()});
      }
      await submitForReview(env,{actorId,releaseId});
    }
    if(v!==version)continue;
    if(['candidate','submitted'].includes(release.status)) await decideReview(env,{releaseId,reviewerId,input:{decision:'approve',reason:'本地预览样例',deviceEvidence:[{device:'desktop',passed:true}],checklist:{1:true,2:true,3:true,4:true,6:true,7:true,8:true}}});
    if(['candidate','submitted','approved'].includes(release.status)) await publishRelease(env,{actorId:reviewerId,releaseId});
  }
  const gamesDir='/work/artifacts/local-preview-web/preview-games';
  for(const file of (await readdir(gamesDir)).sort()){
    const buffer=await readFile(`${gamesDir}/${file}`);
    const entry=readZipDirectory(buffer).files.find(item=>item.name==='aitab.manifest.json');
    const game=JSON.parse(readZipEntry(buffer,entry));
    if(game.kind!=='game'||file!==`${game.appId}.zip`)throw Error('Unexpected preview game package');
    await client.query("INSERT INTO aitab_lite.catalog_apps(app_id,kind,name,summary,developer_id,status,visibility) VALUES($1,'game',$2,$2,$3,'draft','public') ON CONFLICT DO NOTHING",[game.appId,game.name,actorId]);
    const {rows:[existing]}=await client.query('SELECT release_id AS "releaseId",status,artifact_hash AS "artifactHash" FROM aitab_lite.catalog_releases WHERE app_id=$1 AND version=$2 AND channel=$3',[game.appId,game.version,'stable']);
    const release=existing??await createCandidate(env,{actorId,input:{appId:game.appId,version:game.version}});
    const {releaseId}=release;
    if(release.status==='candidate'){
      if(!release.artifactHash)await uploadPackage(env,{actorId,releaseId,buffer,requestId:randomUUID()});
      await submitForReview(env,{actorId,releaseId});
    }
    if(['candidate','submitted'].includes(release.status))await decideReview(env,{releaseId,reviewerId,input:{decision:'approve',reason:'本地桌面游戏预览',deviceEvidence:[{device:'desktop',passed:true}],checklist:{1:true,2:true,3:true,4:true,5:true,6:true,7:true,8:true}}});
    if(['candidate','submitted','approved'].includes(release.status))await publishRelease(env,{actorId:reviewerId,releaseId});
  }
  console.log('Local accounts, agreement, counter and review queue ready');
} finally {await proxy.dispose();await client.end();}
