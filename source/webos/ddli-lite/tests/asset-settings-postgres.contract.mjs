import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import sharp from 'sharp';
import {sessionHash} from '../src/documents.mjs';
import {createAssets} from '../src/assets.mjs';
import {createAssetSettings,createConfiguredAssets} from '../src/asset-settings.mjs';
import {createAssetSettingsHandler} from '../src/asset-settings-handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const database=process.env.DDLI_LITE_TEST_DB,adminUrl=process.env.DDLI_LITE_TEST_ADMIN;
for(const url of [database,adminUrl])if(!url||new URL(url).hostname!=='127.0.0.1'||new URL(url).pathname!=='/ddli_lite_fixture')throw Error('Isolated loopback fixture required');
const adminToken='c'.repeat(43),userToken='d'.repeat(43),secret='asset-settings-isolated-secret-'.repeat(3);
const origin='http://127.0.0.1:18138';
const fields={enabled:true,origin:'https://images.example.test',channel:'s3',channelName:'primary',wallpaperChannelName:'wallpapers',iconChannelName:'',componentChannelName:'',limitBytes:104857600,maxFileBytes:10485760};
async function seed(admin){
 await admin.query("INSERT INTO aitab_lite.members(id) VALUES ('settings-admin'),('settings-user')");
 await admin.query("INSERT INTO aitab_lite.administrators(member_id) VALUES ('settings-admin')");
 await admin.query("INSERT INTO aitab_lite.sessions(token_hash,member_id,expires_at) VALUES ($1,'settings-admin',now()+interval '1 hour'),($2,'settings-user',now()+interval '1 hour')",[sessionHash(adminToken),sessionHash(userToken)]);
}
async function cleanup(admin){
 await admin.query("DELETE FROM aitab_lite.assets WHERE owner_id IN ('settings-admin','settings-user')");
 await admin.query('DELETE FROM aitab_lite.asset_settings');
 await admin.query("DELETE FROM aitab_lite.sessions WHERE member_id IN ('settings-admin','settings-user')");
 await admin.query("DELETE FROM aitab_lite.administrators WHERE member_id='settings-admin'");
 await admin.query("DELETE FROM aitab_lite.members WHERE id IN ('settings-admin','settings-user')");
}
test('encrypted configuration is administrator-only, revisioned and live without credential echo',async()=>{
 const admin=new pg.Pool({connectionString:adminUrl}),pool=new pg.Pool({connectionString:database,max:1});
 try{
  await seed(admin);
  const settings=createAssetSettings({pool,secret}),assets=createConfiguredAssets({pool,settings});
  await assert.rejects(settings.get(userToken),e=>e.status===403);
  assert.equal((await settings.get(adminToken)).revision,0);
  assert.equal((await assets.list(userToken,new URLSearchParams())).enabled,false);
  const credential='fixture-not-a-real-imgbed-token';
  let saved=await settings.save(adminToken,{...fields,expectedRevision:0,token:credential});
  assert.equal(saved.revision,1);assert.equal(saved.tokenConfigured,true);
  assert.equal('token' in saved,false);assert.equal('token_ciphertext' in saved,false);
  assert.equal(JSON.stringify(await settings.get(adminToken)).includes(credential),false);
  const encrypted=(await admin.query('SELECT token_ciphertext FROM aitab_lite.asset_settings')).rows[0].token_ciphertext;
  assert.match(encrypted,/^v1\./);assert.equal(encrypted.includes(credential),false);
  assert.equal((await settings.resolve(userToken)).token,credential);
  assert.equal((await settings.resolve(userToken)).channels.wallpaper,'wallpapers');
  assert.equal((await assets.list(userToken,new URLSearchParams())).enabled,true);
  saved=await settings.save(adminToken,{...fields,expectedRevision:saved.revision,token:'',limitBytes:209715200});
  assert.equal((await settings.resolve(userToken)).token,credential);
  assert.equal((await assets.list(userToken,new URLSearchParams())).usage.limitBytes,209715200);
  await assert.rejects(settings.save(adminToken,{...fields,expectedRevision:1}),e=>e.status===409);
  const wrongKey=createAssetSettings({pool,secret:secret+'rotated'});
  await assert.rejects(wrongKey.resolve(userToken),e=>e.status===503&&!e.message.includes(credential));
  assert.equal((await wrongKey.get(adminToken)).tokenConfigured,true);
  saved=await settings.save(adminToken,{...fields,expectedRevision:saved.revision,enabled:false});
  assert.equal(await settings.resolve(userToken),null);
  assert.equal((await assets.list(userToken,new URLSearchParams())).enabled,false);
  saved=await settings.save(adminToken,{...fields,expectedRevision:saved.revision});
  const handle=createAssetSettingsHandler({settings,origin,csrfSecret:secret});
  assert.equal((await handle(new Request(origin+'/dtab/admin/assets/settings'))).status,401);
  assert.equal((await handle(new Request(origin+'/dtab/admin/assets/settings',{headers:{cookie:'ddli_web_token='+userToken}}))).status,403);
  assert.equal((await handle(new Request(origin+'/dtab/admin/assets/settings',{method:'PUT',headers:{cookie:'ddli_web_token='+adminToken,'content-type':'application/json'},body:JSON.stringify({...fields,expectedRevision:saved.revision})}))).status,403);
  const response=await handle(new Request(origin+'/dtab/admin/assets/settings',{headers:{cookie:'ddli_web_token='+adminToken}}));
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal((await response.text()).includes(credential),false);
  const changed=await handle(new Request(origin+'/dtab/admin/assets/settings',{method:'PUT',headers:{cookie:'ddli_web_token='+adminToken,origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(adminToken,secret),'content-type':'application/json'},body:JSON.stringify({...fields,expectedRevision:saved.revision,clearToken:true,enabled:false})}));
  assert.equal(changed.status,200);saved=(await changed.json()).data;assert.equal(saved.tokenConfigured,false);
  assert.equal((await admin.query('SELECT token_ciphertext FROM aitab_lite.asset_settings')).rows[0].token_ciphertext,'');
  await assert.rejects(settings.save(adminToken,{...fields,expectedRevision:saved.revision}),e=>e.status===400);
 }finally{await cleanup(admin);await pool.end();await admin.end();}
});
test('origin changes cannot strand existing assets or dispatch a stale upload',async()=>{
 const admin=new pg.Pool({connectionString:adminUrl}),pool=new pg.Pool({connectionString:database,max:1});
 try{
  await seed(admin);
  const settings=createAssetSettings({pool,secret});
  let saved=await settings.save(adminToken,{...fields,expectedRevision:0,token:'fixture-token'});
  const snapshot=await settings.resolve(userToken),id=randomUUID();
  await admin.query(`INSERT INTO aitab_lite.assets(id,owner_id,name,purpose,width,height,size,thumb_size,remote_path,thumb_path,url,thumb_url,channel) VALUES($1,'settings-user','image','icon',8,8,1,1,$2,$3,$4,$5,'s3')`,[id,id+'.png',id+'.webp',fields.origin+'/file/'+id+'.png',fields.origin+'/file/'+id+'.webp']);
  await assert.rejects(settings.save(adminToken,{...fields,expectedRevision:saved.revision,origin:'https://other.example.test'}),e=>e.status===409);
  await admin.query("UPDATE aitab_lite.assets SET status='deleted' WHERE id=$1",[id]);
  saved=await settings.save(adminToken,{...fields,expectedRevision:saved.revision,origin:'https://other.example.test'});
  const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#123456'}}).png().toBuffer();
  let invoked=false;
  const stale=createAssets({pool,limits:snapshot,imgbed:{async upload(){invoked=true;throw Error('unexpected upstream request');}}});
  await assert.rejects(stale.upload(userToken,{bytes,name:'image.png',purpose:'icon'}),e=>e.status===409);
  assert.equal(invoked,false);
  assert.equal(Number((await admin.query('SELECT count(*) FROM aitab_lite.asset_uploads')).rows[0].count),0);
 }finally{await cleanup(admin);await pool.end();await admin.end();}
});
