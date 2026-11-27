import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {X509Certificate} from 'node:crypto'
import {verifyDatabaseIdentity} from '../src/config.mjs'
const raw=new X509Certificate(readFileSync(new URL('./fixtures/ipv6-cert.pem',import.meta.url))).raw
test('IPv6 identity uses exact DER IP SAN and rejects absent/wrong identity',()=>{
 assert.equal(verifyDatabaseIdentity('2001:db8::1',{raw}),undefined)
 assert.equal(verifyDatabaseIdentity('2001:0db8:0:0:0:0:0:1',{raw}),undefined)
 assert.equal(verifyDatabaseIdentity('2001:db8::2',{raw}).code,'ERR_TLS_CERT_ALTNAME_INVALID')
 assert.equal(verifyDatabaseIdentity('2001:db8::1',{subject:{CN:'2001:db8::1'}}).code,'ERR_TLS_CERT_ALTNAME_INVALID')
})
