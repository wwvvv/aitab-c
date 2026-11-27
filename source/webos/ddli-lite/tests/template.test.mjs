import test from 'node:test'
import assert from 'node:assert/strict'
import { createTemplate } from '../src/template.mjs'
test('release defaults provide stable original boot contract and version guards',async()=>{
  const source={schemaVersion:1,navConfig:[],baseConfig:{},unionConfig:[]}
  const first=createTemplate(source),second=createTemplate(source)
  assert.deepEqual(first.snapshot(),second.snapshot())
  assert.notEqual(first.snapshot().version,createTemplate({...source,baseConfig:{theme:'dark'}}).snapshot().version)
  const request=path=>new Request('https://example.invalid'+path)
  const response=first.handle(request('/catalog/desktop-template'))
  const result=await response.json()
  assert.equal(result.data.version,result.templateVersion)
  assert.deepEqual(result.data.unionConfig,[])
  assert.equal(first.handle(request('/catalog/desktop-template?templateVersion=1')).status,404)
  assert.equal(first.handle(request('/catalog/desktop-template?templateVersion=1&templateVersion=2')).status,400)
  assert.deepEqual((await first.handle(request('/aitab/defaultNavConfig')).json()).data,[])
})

test('template reader rejects a present non-array unionConfig but accepts omission',()=>{
  const desktop={schemaVersion:1,navConfig:[],baseConfig:{}}
  assert.doesNotThrow(()=>createTemplate(desktop))
  assert.doesNotThrow(()=>createTemplate({...desktop,unionConfig:[]}))
  for(const unionConfig of [null,{},'wrong',4])
    assert.throws(()=>createTemplate({...desktop,unionConfig}),/Invalid native defaults/)
})
