import {createHash} from 'node:crypto';
import {validDesktop,validApps} from '../../ddli-api/src/lib/contracts.mjs';
import {parseHistoryCreate} from './history-protocol.mjs';

const fail=(status=400)=>{throw Object.assign(Error('Invalid sync request'),{status});};
const names=['desktop','apps','notes'];
const hashPattern=/^[a-f0-9]{64}$/;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER;
const keys=(value,allowed)=>{if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail();};

// JSON data only: sorting object keys makes hashes independent of insertion order.
export function stableStringify(value){
 if(Array.isArray(value))return '['+value.map(stableStringify).join(',')+']';
 if(object(value))return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stableStringify(value[key])).join(',')+'}';
 return JSON.stringify(value);
}
const hash=value=>createHash('sha256').update(stableStringify(value)).digest('hex');
export function syncHashes({desktop,apps,notes}){
 const modules={desktop,apps,notes};
 return {dataHash:hash(modules),moduleHashes:Object.fromEntries(names.map(name=>[name,hash(modules[name])]))};
}
export function syncReadResult(snapshot,known={}){
 const {desktop,apps,notes,expected,timestamp}=snapshot;
 const hashes=syncHashes({desktop,apps,notes});
 const hasKnown=known.knownTimestamp!==undefined||known.knownDataHash!==undefined;
 const matches=hasKnown&&(known.knownTimestamp===undefined||known.knownTimestamp===timestamp)&&
  (known.knownDataHash===undefined||known.knownDataHash===hashes.dataHash);
 return matches?{notModified:true,expected,timestamp,...hashes}:{desktop,apps,notes,expected,timestamp,...hashes};
}
export function parseSyncQuery(params){
 const allowed=['knownTimestamp','knownDataHash'];
 for(const key of params.keys())if(!allowed.includes(key)||params.getAll(key).length!==1)fail();
 const result={};
 if(params.has('knownTimestamp')){const text=params.get('knownTimestamp');if(!/^(0|[1-9][0-9]*)$/.test(text)||!integer(Number(text)))fail();result.knownTimestamp=Number(text);}
 if(params.has('knownDataHash')){const value=params.get('knownDataHash');if(!hashPattern.test(value))fail();result.knownDataHash=value;}
 return result;
}
export function parseSyncWrite(input){
 keys(input,['requestId','baseTimestamp','baseDataHash','expected','modules','removedModules','timestamp']);
 const requestId=parseHistoryCreate({requestId:input.requestId}).requestId;
 if(!integer(input.baseTimestamp)||typeof input.baseDataHash!=='string'||!hashPattern.test(input.baseDataHash))fail();
 if(input.timestamp!==undefined&&!integer(input.timestamp))fail();
 const expected=input.expected;
 keys(expected,['desktopRevision','appsRevision','notesCursor','notesEnabled']);
 if(Object.keys(expected).length!==4||!['desktopRevision','appsRevision','notesCursor'].every(key=>integer(expected[key]))||typeof expected.notesEnabled!=='boolean')fail();
 keys(input.modules,names);
 if(Object.hasOwn(input.modules,'desktop')&&!validDesktop(input.modules.desktop))fail();
 if(Object.hasOwn(input.modules,'apps')&&!validApps(input.modules.apps))fail();
 if(Object.hasOwn(input.modules,'notes')&&!Array.isArray(input.modules.notes))fail();
 const removedModules=input.removedModules??[];
 if(!Array.isArray(removedModules)||new Set(removedModules).size!==removedModules.length||removedModules.some(name=>!names.includes(name)||Object.hasOwn(input.modules,name)))fail();
 if(Buffer.byteLength(JSON.stringify(input))>32*1024*1024)fail(413);
 if(Object.hasOwn(input.modules,'desktop')&&Buffer.byteLength(JSON.stringify(input.modules.desktop))>500000)fail(413);
 return {requestId,baseTimestamp:input.baseTimestamp,baseDataHash:input.baseDataHash,expected:{...expected},modules:input.modules,removedModules,...(input.timestamp===undefined?{}:{timestamp:input.timestamp})};
}
