import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicReads} from '../src/public-reads.mjs';
import {createPublicCatalog} from '../src/public-catalog.mjs';

const origin='http://127.0.0.1:18139';

test('public weather reads remain live with redirect rejection', async()=>{
 const options=[];
 const handle=createPublicReads({origin,fetchImpl:async(_url,init)=>{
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
 const handle=createPublicReads({origin,fetchImpl:async()=>{called=true;throw Error('unexpected upstream call');}});
 const catalog=createPublicCatalog();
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
 assert.ok(catalog.paths.has('/website/list'));
 assert.equal(called,false);
});

test('non-snapshot wallpaper providers do not fall back upstream',async()=>{
 let called=false;
 const handle=createPublicReads({origin,fetchImpl:async()=>{called=true;throw Error('unexpected upstream call');}});
 const response=await handle(new Request(origin+'/wallpaper/wallhaven'));
 assert.equal(response.status,503);
 assert.equal(called,false);
});
