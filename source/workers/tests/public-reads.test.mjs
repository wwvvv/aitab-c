import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPublicReads} from '../src/public-reads.mjs';
import {createPublicCatalog} from '../src/public-catalog.mjs';
import {catalogSeedRows} from '../src/catalog-seed.mjs';

const origin='http://127.0.0.1:18139';
const read=async name=>JSON.parse(await readFile(new URL(`../assets/${name}-snapshot.json`,import.meta.url)));
const seed=catalogSeedRows({},await read('widget'),{websites:await read('website'),wallpapers:await read('wallpaper')});
const catalogData={widgets:seed.widgets,websites:seed.websites,wallpapers:seed.wallpapers};
const env={CORS_USER_ORIGINS:[origin],ASSETS:{fetch:async request=>{
 assert.equal(new URL(request.url).pathname,'/__worker/public-catalog.json');
 return Response.json(catalogData);
}}};
const catalog=()=>createPublicCatalog(env);

test('public weather reads remain live with redirect rejection', async()=>{
 const options=[];
 const handle=createPublicReads({origin,env,catalog:catalog(),fetchImpl:async(_url,init)=>{
  options.push(init);
  return new Response('{}',{status:503});
 }});
 const response=await handle(new Request(origin+'/api/getWeather?coords=120,30'));
 assert.equal(response.status,502);
 assert.ok(options.length>0);
 assert.ok(options.every(option=>option.redirect==='error'));
});

test('public catalogs paginate the shipped snapshots locally',async()=>{
 let called=false;
 const handle=createPublicReads({origin,env,catalog:catalog(),fetchImpl:async()=>{called=true;throw Error('unexpected upstream call');}});
 const loadedCatalog=catalog();
 for(const [path,query] of [
  ['/website/list','size=2'],
  ['/widget/list','size=2'],
  ['/wallpaper/list','size=2'],
 ]){
  const first=await handle(new Request(`${origin}${path}?${query}&page=1`));
  const second=await handle(new Request(`${origin}${path}?${query}&page=2`));
  assert.equal(first.status,200,path);
  assert.equal(second.status,200,path);
  const a=await first.json(),b=await second.json();
  assert.ok(a.count>2,path);
  assert.equal(a.data.length,2,path);
  assert.equal(b.data.length,2,path);
  assert.notEqual(a.data[0]._id,b.data[0]._id,path);
 }
 assert.ok(loadedCatalog.paths.has('/website/list'));
 assert.equal(called,false);
});

test('non-snapshot wallpaper providers do not fall back upstream',async()=>{
 let called=false;
 const handle=createPublicReads({origin,env,catalog:catalog(),fetchImpl:async()=>{called=true;throw Error('unexpected upstream call');}});
 const response=await handle(new Request(origin+'/wallpaper/wallhaven'));
 assert.equal(response.status,503);
 assert.equal(called,false);
});
