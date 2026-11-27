import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {loadItab2331} from '../src/itab-2331.mjs';
import {adaptItabWindow} from '../src/itab-2331-window.mjs';

const root=new URL('../../../../',import.meta.url);

test('public entry documents retain a device-width viewport without zoom restrictions',async()=>{
 const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8'));
 const origin='http://127.0.0.1:18138';
 const handle=await loadItab2331({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory,origin});
 for(const path of ['/','/newtab.html','/index.html','/app.html','/share.html']){
  const response=handle(new Request(origin+path));
  assert.equal(response.status,200,path);
  const html=await response.text();
  const viewports=[...html.matchAll(/<meta\s+name="viewport"\s+content="([^"]+)"\s*\/?\s*>/gi)];
  assert.equal(viewports.length,1,path);
  assert.equal(viewports[0][1],'width=device-width,initial-scale=1.0',path);
 }
});

test('both native window close controls expose keyboard-operable button semantics',async()=>{
 const original=await readFile(new URL('source/vendor/itab-2.3.31/chunks/d-dialog-BK8MwWUY.js',root));
 const adapted=adaptItabWindow(original).toString();
 const controls=[...adapted.matchAll(/p\("span",\{class:"close-window",role:"button",tabindex:"0",onKeydown:e=>\{if\(e\.key==="Enter"\|\|e\.key===" "\)\{e\.preventDefault\(\);te\(\)\}\}/g)];
 assert.equal(controls.length,2);
 assert.equal((adapted.match(/"aria-label":"关闭"/g)||[]).length,2);
});
