import test from 'node:test';import assert from 'node:assert/strict';
import {HISTORY_LIMIT,parseHistoryCreate,parseHistoryRestore} from '../src/history-protocol.mjs';
const requestId='11111111-1111-4111-8111-111111111111',snapshotId='22222222-2222-4222-8222-222222222222';
const expected={desktopRevision:5,appsRevision:5,notesCursor:13,notesEnabled:true};
const restore=()=>({requestId,snapshotId,scopes:['todos','desktop','notes'],expected:{...expected}});
const rejected=fn=>assert.throws(fn,error=>error.status===400);
test('history manual creation has fixed ten-point retention and rejects client ownership or content',()=>{
 assert.equal(HISTORY_LIMIT,10);assert.deepEqual(parseHistoryCreate({requestId,label:' 手动保存 '}),{requestId,label:'手动保存'});
 for(const extra of [{ownerId:'other'},{content:{}},{limit:100},{label:'x'.repeat(81)},{label:'a\nb'}])rejected(()=>parseHistoryCreate({requestId,...extra}));
});
test('history restore requires explicit scopes and complete expected version vector',()=>{
 const input=restore(),parsed=parseHistoryRestore(input);assert.deepEqual(parsed.scopes,['desktop','notes','todos']);input.expected.notesCursor=99;assert.equal(parsed.expected.notesCursor,13);
 for(const scopes of [[],['notes','notes'],['all'],['desktop','notes','todos','unknown']])rejected(()=>parseHistoryRestore({...restore(),scopes}));
 for(const extra of [{ownerId:'other'},{force:true},{snapshot:{}}])rejected(()=>parseHistoryRestore({...restore(),...extra}));
 for(const key of Object.keys(expected)){const input=restore();delete input.expected[key];rejected(()=>parseHistoryRestore(input));}
 for(const bad of [-1,1.5,Number.MAX_SAFE_INTEGER,Infinity,'13'])rejected(()=>parseHistoryRestore({...restore(),expected:{...expected,notesCursor:bad}}));
});
test('history identities and payload types fail closed',()=>{
 for(const value of [null,[],{},'bad']){rejected(()=>parseHistoryCreate(value));rejected(()=>parseHistoryRestore(value));}
 for(const value of ['../other','',123]){rejected(()=>parseHistoryCreate({requestId:value}));rejected(()=>parseHistoryRestore({...restore(),snapshotId:value}));}
 assert.deepEqual(parseHistoryRestore({...restore(),scopes:['notes']}).scopes,['notes']);
});
