// History is owned by the authenticated transaction, never a request ownerId.
export const HISTORY_LIMIT=10;
const fail=()=>{throw Object.assign(Error('Invalid history request'),{status:400});};
function keys(value,allowed){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))fail();}
function id(value){if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))fail();return value.toLowerCase();}
export function parseHistoryCreate(input){
 keys(input,['requestId','label']);const requestId=id(input.requestId),label=input.label??'';
 if(typeof label!=='string'||[...label].length>80||/[\x00-\x1f\x7f]/.test(label))fail();
 return {requestId,label:label.trim()};
}
export function parseHistoryRestore(input){
 keys(input,['requestId','snapshotId','scopes','expected']);
 const requestId=id(input.requestId),snapshotId=id(input.snapshotId);
 const allowed=['desktop','notes','todos'];
 if(!Array.isArray(input.scopes)||!input.scopes.length||input.scopes.length>3||new Set(input.scopes).size!==input.scopes.length||input.scopes.some(s=>!allowed.includes(s)))fail();
 keys(input.expected,['desktopRevision','appsRevision','notesCursor','notesEnabled']);
 for(const k of ['desktopRevision','appsRevision','notesCursor'])if(!Number.isSafeInteger(input.expected[k])||input.expected[k]<0||input.expected[k]>=Number.MAX_SAFE_INTEGER)fail();
 if(typeof input.expected.notesEnabled!=='boolean')fail();
 return {requestId,snapshotId,scopes:allowed.filter(s=>input.scopes.includes(s)),expected:{...input.expected}};
}
