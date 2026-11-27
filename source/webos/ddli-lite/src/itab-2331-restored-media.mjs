import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

// The 2.3.31 media engine uses an external iframe whose origin allowlist does
// not accept 127.0.0.1. Run the same FFmpeg core and worker locally instead.
export const restoredMediaModulePath='/chunks/index-COgGUC9N.js';
const codecRoot=new URL('../vendor/restore-media-ffmpeg/',import.meta.url);
export async function loadRestoredMediaFiles(){
  const provenance=JSON.parse(await readFile(new URL('provenance.json',codecRoot),'utf8'));
  const expected=new Set(['worker.js','ffmpeg-core.js','ffmpeg-core.wasm']);
  const assets=new Map();
  for(const entry of provenance.files){
    if(!expected.delete(entry.file))throw Error('RESTORED_MEDIA_PROVENANCE');
    const bytes=await readFile(new URL(entry.file,codecRoot));
    if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('RESTORED_MEDIA_INTEGRITY');
    assets.set('/ddli.cn/restore-media-ffmpeg/'+entry.file,bytes);
  }
  if(expected.size)throw Error('RESTORED_MEDIA_PROVENANCE');
  return assets;
}

export function adaptRestoredMedia(path,bytes){
  if(path!==restoredMediaModulePath)throw Error('RESTORED_MEDIA_PATH');
  let source=bytes.toString();
  const classStart=source.indexOf('const bu=new class extends r{');
  const start=source.indexOf('async load(){',classStart);
  const end=source.indexOf('run(e){',start);
  if(classStart<0||start<0||end<0||!source.slice(start,end).includes('https://widget.itab.link/ffmpeg/'))throw Error('RESTORED_MEDIA_CHANGED');
  const load='async load(){if(this.inited)return;if(this.loadingPromise)return this.loadingPromise;this.ffmpeg.on("progress",e=>this.emit("progress",e));this.ffmpeg.on("log",e=>this.emit("log",e));this.loadingPromise=this.ffmpeg.load({classWorkerURL:"/ddli.cn/restore-media-ffmpeg/worker.js",coreURL:new URL("/ddli.cn/restore-media-ffmpeg/ffmpeg-core.js",location.href).href,wasmURL:new URL("/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm",location.href).href}).then(()=>{this.inited=!0},e=>{this.loadingPromise=null;throw e});return this.loadingPromise}';
  source=source.slice(0,start)+load+source.slice(end);
  const mode='t(this,"iframeMode",!0),t(this,"iframe",null)';
  const terminate='this.inited=!1,this.iframe&&(this.iframe.remove(),this.iframe=null)';
  if(source.indexOf(mode,classStart)<0||source.indexOf(terminate,classStart)<0)throw Error('RESTORED_MEDIA_CHANGED');
  source=source.replace(mode,'t(this,"iframeMode",!1),t(this,"iframe",null)');
  source=source.replace(terminate,'this.inited=!1,this.loadingPromise=null,this.iframe&&(this.iframe.remove(),this.iframe=null)');
  return Buffer.from(source);
}
