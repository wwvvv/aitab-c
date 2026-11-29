import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';

// Check all emitted bytes, not just the JavaScript entry or a list of extensions.
export async function checkPublicWidgetOutput(dir){
 let files=0;
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const file=path.join(dir,entry.name);
  if(entry.isDirectory()){files+=await checkPublicWidgetOutput(file);continue;}
  if(/itab(?:\\?\.)link/i.test(entry.name)||/itab(?:\\?\.)link/i.test((await readFile(file)).toString('latin1')))throw Error(`PUBLIC_PROVIDER_HOST_IN_OUTPUT: ${file}`);
  files++;
 }
 return files;
}
