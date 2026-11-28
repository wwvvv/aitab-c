import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {readFileSync} from 'node:fs'
import {X509Certificate} from 'node:crypto'
import {buildConfig,validateDatabaseTlsName} from '../src/config.mjs'
import {buildApiDeploymentConfig} from '../src/deployment-config.mjs'
import {testPgPasswordUrl} from './test-pg-credentials.mjs'
const env={DDLI_LITE_MODE:'api',DDLI_LITE_ORIGIN:'https://preview.example.org',DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@127.0.0.1:15439/ddli_lite_preview`,DDLI_LITE_CSRF_SECRET:'fixture-only-csrf-secret-'.repeat(3),DDLI_SERVICE_KEY:'a'.repeat(64)}
test('API mode uses explicit loopback database and verifies TLS without overwriting identity',()=>{
 const d=buildApiDeploymentConfig(env)
 assert.equal(d.config.poolOptions.host,'127.0.0.1')
 assert.equal(d.config.poolOptions.port,15439)
 assert.equal(d.config.poolOptions.ssl.rejectUnauthorized,true)
 assert.equal(typeof d.config.poolOptions.ssl.checkServerIdentity,'function')
 assert.equal(d.apiOrigin,'https://tabapi.ddli.cn');assert.equal(d.port,38283)
 assert.equal(d.probe,false);assert.equal(d.backupDirectories,null)
 const production=buildApiDeploymentConfig({...env,DDLI_LITE_ORIGIN:'https://tab.example.org',DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime_prod:${encodeURIComponent(testPgPasswordUrl+'-other')}@localhost:15440/ddli_lite_production`,DDLI_API_ORIGIN:'https://api.example.org',DDLI_API_PORT:'38284'})
 assert.equal(production.config.poolOptions.database,'ddli_lite_production')
 assert.equal(production.config.poolOptions.user,'ddli_runtime_prod')
 assert.equal(production.port,38284)
})
test('API config rejects public databases, insecure origins, elevated users and malformed controls',()=>{
 for(const patch of [
  {DDLI_LITE_MODE:'makers'},{DDLI_LITE_ORIGIN:'http://127.0.0.1:18149'},
  {DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@pg.example.org/ddli_lite_preview`},
  {DDLI_LITE_DATABASE_URL:`postgresql://postgres:${testPgPasswordUrl}@127.0.0.1/ddli_lite_preview`},
  {DDLI_API_ORIGIN:env.DDLI_LITE_ORIGIN},{DDLI_API_ORIGIN:'http://api.example.org'},
  {DDLI_API_ORIGIN:'https://api.example.org/path'},{DDLI_API_PORT:'0'},
  {DDLI_API_PORT:'65536'},{DDLI_API_PORT:' 38283'},{DDLI_API_PROBE:'true'},
  {DDLI_SERVICE_KEY:'not-a-key'},{DDLI_ICON_DIRECTORY:'relative'},
  {UNEXPECTED_SECRET:'fixture'},{DDLI_API_PORT:38283}
 ])assert.throws(()=>buildApiDeploymentConfig({...env,...patch}))
 assert.throws(()=>buildConfig({...env,DDLI_LITE_CONTAINER:'1'}))
})
test('explicit API TLS identity preserves loopback routing and strictly matches retained certificate SAN',()=>{
 const ca='-----BEGIN CERTIFICATE-----\nSYNTHETIC_CA_FIXTURE\n-----END CERTIFICATE-----'
 const ipv6=new X509Certificate(readFileSync(new URL('./fixtures/ipv6-cert.pem',import.meta.url))).raw
 const cases=[
  ['203.0.113.9',{subjectaltname:'IP Address:203.0.113.9'},{subjectaltname:'IP Address:203.0.113.10'}],
  ['pg.example.test',{subjectaltname:'DNS:pg.example.test'},{subjectaltname:'DNS:other.example.test'}],
  ['2001:db8::1',{raw:ipv6},{subject:{CN:'2001:db8::1'}}]
 ]
 for(const [identity,matching,wrong] of cases){
  const d=buildApiDeploymentConfig({...env,DDLI_LITE_DB_TLS_NAME:identity,DDLI_LITE_DB_CA:ca})
  assert.equal(d.config.poolOptions.host,'127.0.0.1')
  assert.equal(d.config.poolOptions.port,15439)
  assert.equal(d.config.poolOptions.ssl.rejectUnauthorized,true)
  assert.equal(d.config.poolOptions.ssl.ca,ca)
  assert.equal(d.config.poolOptions.ssl.checkServerIdentity('127.0.0.1',matching),undefined)
  assert.equal(d.config.poolOptions.ssl.checkServerIdentity(identity,wrong).code,'ERR_TLS_CERT_ALTNAME_INVALID')
 }
 const defaults=buildApiDeploymentConfig(env).config.poolOptions.ssl
 assert.equal(defaults.checkServerIdentity('203.0.113.9',{subjectaltname:'IP Address:127.0.0.1'}),undefined)
 assert.equal(defaults.checkServerIdentity('127.0.0.1',cases[0][1]).code,'ERR_TLS_CERT_ALTNAME_INVALID')
})
test('TLS identity rejects ambiguous inputs and cannot relax the local/Makers contracts',()=>{
 for(const value of ['', ' pg.example.test','pg.example.test ', 'https://pg.example.test','pg.example.test:5432',
  '*.example.test','pg..example.test','.example.test','pg.example.test.','-pg.example.test','pg-.example.test',
  'pg_name.example.test','a'.repeat(64)+'.example.test','a.'.repeat(127), '256.1.1.1', '[2001:db8::1]',
  'fe80::1%eth0','pg.example.test\n','例子.example.test',false,null])
  assert.throws(()=>validateDatabaseTlsName(value),{code:'LITE_TLS_NAME_INVALID'})
 for(const patch of [
  {DDLI_LITE_MODE:'makers',DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@pg.example.test/ddli_lite_preview`},
  {DDLI_LITE_MODE:'local',DDLI_LITE_ORIGIN:'http://127.0.0.1:18149'}
 ])assert.throws(()=>buildConfig({...env,...patch,DDLI_LITE_DB_TLS_NAME:'pg.example.test'}),{code:'LITE_TLS_NAME_MODE_INVALID'})
 assert.throws(()=>buildApiDeploymentConfig({...env,DDLI_LITE_DB_TLS_NAME:'pg.example.test',
  DDLI_LITE_DATABASE_URL:`postgresql://ddli_runtime:${testPgPasswordUrl}@pg.example.test/ddli_lite_preview`}),{code:'LITE_API_LOOPBACK_DATABASE_REQUIRED'})
})
test('backup capability is explicitly configured with two distinct absolute read-only roots',()=>{
 const scheduled=path.resolve('fixture-backups/scheduled'),manual=path.resolve('fixture-backups/manual')
 assert.throws(()=>buildApiDeploymentConfig({...env,DDLI_BACKUP_SCHEDULED_DIRECTORY:scheduled}))
 assert.throws(()=>buildApiDeploymentConfig({...env,DDLI_BACKUP_SCHEDULED_DIRECTORY:scheduled,DDLI_BACKUP_MANUAL_DIRECTORY:scheduled}))
 const d=buildApiDeploymentConfig({...env,DDLI_BACKUP_SCHEDULED_DIRECTORY:scheduled,DDLI_BACKUP_MANUAL_DIRECTORY:manual})
 assert.deepEqual(d.backupDirectories,{scheduled,manual})
})
