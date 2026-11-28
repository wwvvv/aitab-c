import test from 'node:test'
import assert from 'node:assert/strict'
import {checkMakersReadiness} from '../scripts/check-makers-readiness.mjs'
import {testPgPasswordUrl} from './test-pg-credentials.mjs'
const input=()=>({env:{DDLI_LITE_ORIGIN:'https://preview.test',DDLI_SERVICE_KEY:'a'.repeat(64)},edgeone:{nodeVersion:'22.11.0',outputDirectory:'public',cloudFunctions:{maxDuration:30}},manifest:{localCheck:false,origin:'https://preview.test'}})
test('offline inspection can never claim cloud connectivity or authorize deployment',()=>{
 const result=checkMakersReadiness(input());assert.equal(result.readyToDeploy,false)
 assert.equal(result.blockers.includes('RUNTIME_CONFIG_NOT_READY'),false)
 assert.ok(result.blockers.includes('MAKERS_TO_API_HTTPS_NOT_EXECUTED'));assert.equal(result.cloudDeployed,false)
})
test('placeholder and origin mismatch are explicit blockers without secrets',()=>{
 const value=input();value.env.DDLI_LITE_ORIGIN='https://REPLACE.example.invalid'
 const result=checkMakersReadiness(value);assert.ok(result.blockers.includes('RUNTIME_CONFIG_NOT_READY'))
 assert.ok(result.blockers.includes('CANDIDATE_ORIGIN_MISMATCH'));assert.ok(!JSON.stringify(result).includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'))
})
test('both conflicting official region shapes require confirmation',()=>{
 for(const nested of [true,false]){const value=input();(nested?value.edgeone.cloudFunctions:value.edgeone).mainlandRegions=['ap-shanghai'];assert.ok(checkMakersReadiness(value).blockers.includes('NON_CANONICAL_REGION_CONFIG'))}
})
test('local candidate and extra included files cannot silently pass',()=>{
 const value=input();value.manifest.localCheck=true;value.edgeone.cloudFunctions.includeFiles=['**/*']
 const result=checkMakersReadiness(value);assert.ok(result.blockers.includes('NOT_CLOUD_CANDIDATE'));assert.ok(result.blockers.includes('EXTRA_FILES_REQUIRE_SECRET_REVIEW'))
})

test('Makers configuration refuses database credentials; only the API owns database access',()=>{
 const value=input();value.env.DDLI_LITE_DATABASE_URL=`postgresql://private:${testPgPasswordUrl}@127.0.0.1/db`;
 const result=checkMakersReadiness(value);
 assert.ok(result.blockers.includes('RUNTIME_CONFIG_NOT_READY'));
 assert.ok(result.blockers.includes('API_DATABASE_TLS_AND_MIGRATIONS_NOT_VERIFIED'));
 assert.ok(!JSON.stringify(result).includes('postgresql://'));
})
