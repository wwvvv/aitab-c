import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Both clients use dedicated, newly provisioned accounts in the local Worker.
export async function checkLayout({callA,callB}) {
  const layout='/api/v1/me/desktop',pull='/api/v1/sync/pull',push='/api/v1/sync/push';
  const document=name=>({schemaVersion:1,baseConfig:{},navConfig:[{id:'group',name,children:[]}],unionConfig:[]});
  async function call(client,path,method='GET',body) {
    const response=await client(path,{method,body});
    assert.equal(response.headers.get('cache-control'),'no-store');
    return {status:response.status,...await response.json()};
  }
  for(const [client,path] of [[callA,pull],[callB,layout]]) {
    const initial=await call(client,path);
    assert.equal(initial.status,200);assert.deepEqual(initial.data,{revision:0,desktop:null});
  }
  const operations=['first','second'].map(name=>({expectedRevision:0,operationId:randomUUID(),desktop:document(name)}));
  const results=await Promise.all([call(callA,layout,'PUT',operations[0]),call(callA,push,'POST',operations[1])]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const i=results.findIndex(r=>r.status===200),winner=operations[i];
  assert.equal(results[1-i].error?.code,'REVISION_CONFLICT');
  assert.equal(results[i].data.revision,1);
  const replay=await call(callA,push,'POST',winner);
  assert.equal(replay.status,200);assert.equal(replay.data.revision,1);
  const reused=await call(callA,layout,'PUT',{...winner,desktop:document('different')});
  assert.equal(reused.status,409);assert.equal(reused.error?.code,'OPERATION_ID_REUSED');
  for(const path of [layout,pull])assert.deepEqual((await call(callA,path)).data,{revision:1,desktop:winner.desktop});
  const next={expectedRevision:1,operationId:randomUUID(),desktop:document('new version')};
  assert.equal((await call(callA,push,'POST',next)).data.revision,2);
  assert.equal((await call(callA,layout,'PUT',winner)).data.revision,1);
  assert.deepEqual((await call(callA,pull)).data,{revision:2,desktop:next.desktop});
  assert.deepEqual((await call(callB,pull)).data,{revision:0,desktop:null});
  const separate=await call(callB,layout,'PUT',{...winner,desktop:document('second account')});
  assert.equal(separate.status,200);assert.equal(separate.data.revision,1);
  assert.deepEqual((await call(callA,pull)).data,{revision:2,desktop:next.desktop});
  console.log('PASS layout: concurrent first save, stale write, idempotent replay, operation ID reuse, account isolation');
}
