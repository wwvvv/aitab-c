import test from 'node:test'
import assert from 'node:assert/strict'
import {createAdminHandler} from '../src/admin-handler.mjs'
const origin='https://preview.example.org',secret='fixture-csrf-only-'.repeat(3)
const request=token=>new Request(origin+'/dtab/admin/capabilities',{headers:token?{cookie:'ddli_web_token='+token.repeat(8)}:{}})
test('deployment capabilities require an administrator and reveal no configuration paths',async()=>{
 const admin={authorize:async token=>{if(token!=='admin'.repeat(8))throw Object.assign(Error(),{status:403})}}
 const handler=createAdminHandler({admin,origin,csrfSecret:secret,notesV2:true,historyRestore:true})
 assert.equal((await handler(request())).status,401)
 assert.equal((await handler(request('member'))).status,403)
 const response=await handler(request('admin'))
 assert.equal(response.status,200)
 assert.deepEqual((await response.json()).data,{backups:{enabled:false,readOnly:true},notesV2:true,historyRestore:true})
 const enabled=createAdminHandler({admin,origin,csrfSecret:secret,backups:{list(){throw Error('should not list archives')}}})
 assert.deepEqual((await (await enabled(request('admin'))).json()).data.backups,{enabled:true,readOnly:true})
})
