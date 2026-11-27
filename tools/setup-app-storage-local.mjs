import {readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';

const path=new URL('../runtime/workers/.dev.vars',import.meta.url);
const previous=await readFile(path,'utf8');
if(!/^APP_STORAGE_KEY=/m.test(previous)){
 await writeFile(path,previous.trimEnd()+'\nAPP_STORAGE_KEY="'+randomBytes(32).toString('base64url')+'"\n',{mode:0o600});
 console.log(JSON.stringify({configured:true,existingKeysPreserved:true,restartRequired:true}));
}else console.log(JSON.stringify({configured:true,existingKeysPreserved:true,restartRequired:false}));
