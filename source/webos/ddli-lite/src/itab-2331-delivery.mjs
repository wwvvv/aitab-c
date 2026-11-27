// Local qualification reader. Requires the reviewed source package as an
// independent authority; this is not yet a standalone cloud deployment reader.
import {readFile,readdir,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildItab2331Assets,isItab2331PublicAsset,createItab2331AssetHandler} from './itab-2331.mjs';
import {ITAB_2331_INVENTORY_SHA256} from './itab-2331-inventory.mjs';
const reject=()=>{throw Error('ITAB_2331_DELIVERY_REJECTED');};
const hash=b=>createHash('sha256').update(b).digest('hex');
async function walk(root,prefix='') {
  const names=[];
  for(const e of await readdir(path.join(root,prefix),{withFileTypes:true})) {
    if(e.isSymbolicLink())reject();
    const name=prefix+e.name;
    if(e.isDirectory())names.push(...await walk(root,name+'/'));
    else {if(!e.isFile())reject();names.push(name);}
  }
  return names;
}
export async function loadItab2331Delivery({directory,sourceDirectory,inventory,origin}) {
  const root=path.resolve(directory);
  if(await realpath(root)!==root)reject();
  async function read(relative,max=64_000_000) {
    // 64MB covers the verified ffmpeg core wasm (~32MB) served from /ddli.cn/restore-media-ffmpeg/.
    const file=path.join(root,relative);
    if(await realpath(file)!==file)reject();
    const stat=await lstat(file);
    if(!stat.isFile()||stat.size>max)reject();
    return readFile(file);
  }
  const manifest=JSON.parse(await read('native-delivery.json',2_000_000));
  if(manifest.schemaVersion!==2||manifest.version!=='2.3.31'||manifest.originalFiles!==593||
     manifest.originalInventorySHA256!==ITAB_2331_INVENTORY_SHA256||manifest.entry!=='public/newtab.html'||
     manifest.rootRoute!=='/newtab.html'||manifest.localExportOnly!==true||manifest.deploymentReady!==false||
     !Array.isArray(manifest.files))reject();
  const expected=new Map([...await buildItab2331Assets({directory:sourceDirectory,inventory})].filter(([name])=>isItab2331PublicAsset(name)));
  if(manifest.staticFiles!==expected.size||manifest.files.length!==expected.size)reject();
  const verified=new Map();
  for(const item of manifest.files) {
    if(typeof item?.path!=='string'||!item.path.startsWith('public/'))reject();
    const route=item.path.slice(6);
    // Membership in the independently verified route set prevents traversal.
    if(!expected.has(route)||verified.has(route))reject();
    const bytes=await read(item.path);
    if(bytes.length!==item.bytes||hash(bytes)!==item.sha256||!bytes.equals(Buffer.from(expected.get(route))))reject();
    verified.set(route,bytes);
  }
  const names=['native-delivery.json',...manifest.files.map(f=>f.path)].sort();
  if(JSON.stringify((await walk(root)).sort())!==JSON.stringify(names))reject();
  return createItab2331AssetHandler(verified,origin);
}
