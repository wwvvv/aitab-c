import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEnvironment } from '../scripts/build-makers.mjs'
test('official builder receives allowlisted tools and public Origin, never shell credentials',()=>{
  process.env.DDLI_BUILD_TEST_SECRET='must-not-inherit'
  try{
    const env=buildEnvironment({candidate:'C:\\fixture',origin:'https://fixture.example.invalid'})
    assert.equal(env.DDLI_BUILD_TEST_SECRET,undefined)
    assert.equal(env.DDLI_LITE_DATABASE_URL,undefined)
    assert.equal(env.DDLI_LITE_CSRF_SECRET,undefined)
    assert.equal(Object.keys(env).length,19)
    assert.equal(env.USERNAME,'builder')
    assert.equal(env.USERDOMAIN,'DDLI_BUILD')
    assert.equal(env.DDLI_LITE_ORIGIN,'https://fixture.example.invalid')
  }finally{delete process.env.DDLI_BUILD_TEST_SECRET}
})
