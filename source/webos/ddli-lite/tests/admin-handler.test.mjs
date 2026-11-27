import test from 'node:test';import assert from 'node:assert/strict';
import {createAdminHandler} from '../src/admin-handler.mjs';import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const origin='http://127.0.0.1:18148',secret='s'.repeat(40),token='t'.repeat(43);
test('admin transport rejects missing cookie, wrong origin, missing CSRF and malformed body',async()=>{
 let called=0;const handler=createAdminHandler({origin,csrfSecret:secret,admin:{list:async()=>[],create:async()=>{called++;return{id:'new'}}}});
 const headers={'Content-Type':'application/json',Origin:origin,'X-Dtab-Client':'newtab-v1',Cookie:'ddli_web_token='+token,'X-Dtab-CSRF':csrfFor(token,secret)};
 assert.equal((await handler(new Request(origin+'/dtab/admin/users'))).status,401);
 for(const key of ['Origin','X-Dtab-CSRF']){const bad={...headers};delete bad[key];assert.equal((await handler(new Request(origin+'/dtab/admin/users',{method:'POST',headers:bad,body:'{}'}))).status,403);}
 assert.equal((await handler(new Request(origin+'/dtab/admin/users',{method:'POST',headers,body:'[]'}))).status,400);
 assert.equal(called,0);
 assert.equal((await handler(new Request(origin+'/dtab/admin/users',{method:'POST',headers,body:'{}'}))).status,200);assert.equal(called,1);
});
