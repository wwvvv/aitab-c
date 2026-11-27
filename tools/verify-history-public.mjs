// Read-only checks for the selected 18149 acceptance site. No account credentials.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root),'utf8'));
assert.equal(instance.origin,'http://127.0.0.1:18149');
assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const checks=[];
async function get(path,check){
 const response=await fetch(instance.origin+path,{redirect:'error',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200,path);
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 const payload=await response.json();assert.equal(payload.code,200,path);check(payload.data);
 checks.push({path,status:response.status,items:Array.isArray(payload.data)?payload.data.length:undefined});
}
const nonempty=data=>assert.ok(Array.isArray(data)&&data.length>0);
await get('/compat/status',data=>{assert.equal(data.identity,false);assert.equal(data.database,false);assert.equal(data.writes,false)});
// Fixed public sample city, not a visitor's location.
await get('/api/weather/city?city='+encodeURIComponent('北京'),nonempty);
await get('/api/getWeather?location=101010100',data=>{assert.ok(data.now&&typeof data.now==='object');assert.ok(data.daily_forecast)});
await get('/api/top/category',nonempty);
await get('/api/top/list?id=Jb0vmloB1G&size=10',data=>{nonempty(data);assert.equal(data.length,10);assert.ok(data.every(row=>typeof row.title==='string'&&/^https?:\/\//.test(row.link)))});
await get('/wallpaper/category',nonempty);
await get('/wallpaper/list?page=1&size=12',data=>{nonempty(data);assert.equal(data.length,12)});
await get('/widget/list?name=PDF&category=&page=1&size=12',data=>{nonempty(data);assert.ok(data.some(row=>row.component==='pdfConvert'))});
for(const [path,method,expected] of [['/widget/list?token=synthetic', 'GET',400],['/widget/list','POST',405]]){
 const response=await fetch(instance.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,expected);checks.push({path,method,status:response.status});
}
const report={timestamp:new Date().toISOString(),origin:instance.origin,passed:true,actualHttp:true,browserVerified:false,credentialsSent:false,fixedPublicSampleCity:'北京 / 101010100',checks,
 scope:'Current public provider responses only; does not prove all categories, weather accuracy, page rendering, or indefinite provider availability.'};
await writeFile(new URL('artifacts/itab-2.3.31/history-public-http.json',root),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
