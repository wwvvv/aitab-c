import test from 'node:test';
import assert from 'node:assert/strict';
import {splitReadingSettings,loadReadingConnections,saveReadingSettings,connectionKey} from '../source/apps/lightread/src/ddli/settings.ts';
const memory=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),data};};
test('shared reading preferences never serialize external credentials',()=>{
 const s=splitReadingSettings({language:'zh',reader:{fontSize:20},aiApiKey:'fixture-key',webdavPass:'fixture-pass'});
 assert.equal(s.preferences.language,'zh');assert.deepEqual(s.preferences.reader,{fontSize:20});assert.equal(s.preferences.aiApiKey,undefined);assert.equal(s.preferences.webdavPass,undefined);assert.equal(s.connections.aiApiKey,'fixture-key');
});
test('historical unscoped connections are retained but not assigned to an account',()=>{
 const s=memory();s.setItem('lightread-settings',JSON.stringify({language:'zh',aiApiKey:'legacy-fixture',aiBaseUrl:'https://example.invalid'}));
 const a=loadReadingConnections('A',s);assert.equal(a.aiApiKey,'');assert.equal(a.aiBaseUrl,'');assert.equal(JSON.parse(s.getItem('ddli-reading-unassigned-connections-v1')).aiApiKey,'legacy-fixture');assert.deepEqual(JSON.parse(s.getItem('lightread-settings')),{language:'zh'});
});
test('account and guest connection profiles stay independent',()=>{
 const s=memory();saveReadingSettings({language:'zh',aiProvider:'custom',aiBaseUrl:'https://example.invalid',aiModel:'fixture',aiApiKey:'A-fixture'},'A',s);
 assert.equal(loadReadingConnections('A',s).aiApiKey,'A-fixture');assert.equal(loadReadingConnections('B',s).aiApiKey,'');assert.equal(loadReadingConnections('guest',s).aiApiKey,'');assert.equal(JSON.parse(s.getItem('lightread-settings')).aiApiKey,undefined);
});
test('a corrupt scoped connection does not inherit another profile',()=>{
 const s=memory();saveReadingSettings({aiApiKey:'A-fixture'},'A',s);s.setItem(connectionKey('B'),'{bad');assert.equal(loadReadingConnections('B',s).aiApiKey,'');assert.equal(loadReadingConnections('A',s).aiApiKey,'A-fixture');
});
