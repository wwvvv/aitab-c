import jpegDecode,{init as initJpeg} from '@jsquash/jpeg/decode.js';
import pngDecode,{init as initPng} from '@jsquash/png/decode.js';
import webpDecode,{init as initWebp} from '@jsquash/webp/decode.js';
import webpEncode,{init as initEncoder} from '@jsquash/webp/encode.js';
import jpegWasm from '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm';
import pngWasm from '@jsquash/png/codec/pkg/squoosh_png_bg.wasm';
import webpWasm from '@jsquash/webp/codec/dec/webp_dec.wasm';
import encoderWasm from '@jsquash/webp/codec/enc/webp_enc.wasm';
import simdEncoderWasm from '@jsquash/webp/codec/enc/webp_enc_simd.wasm';
import {simd} from 'wasm-feature-detect';
import {GifReader} from 'omggif';
import {fail} from './security.mjs';

export const MAX_IMAGE_PIXELS=8000000;
const formats=new Map();
let encoder;
function metadata(b){
 if(b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {format:'png',width:b.readUInt32BE(16),height:b.readUInt32BE(20)};
 if(b.length>=10&&/^GIF8[79]a$/.test(b.toString('ascii',0,6)))return {format:'gif',width:b.readUInt16LE(6),height:b.readUInt16LE(8)};
 if(b.length>=30&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
  const kind=b.toString('ascii',12,16);
  if(kind==='VP8X')return {format:'webp',width:1+b.readUIntLE(24,3),height:1+b.readUIntLE(27,3)};
  if(kind==='VP8 '&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a)return {format:'webp',width:b.readUInt16LE(26)&0x3fff,height:b.readUInt16LE(28)&0x3fff};
  if(kind==='VP8L'&&b[20]===0x2f)return {format:'webp',width:1+(b.readUInt32LE(21)&0x3fff),height:1+((b.readUInt32LE(21)>>>14)&0x3fff)};
 }
 if(b.length>4&&b[0]===255&&b[1]===216){
  let p=2;
  while(p+3<b.length){if(b[p++]!==255)break;while(b[p]===255)p++;const marker=b[p++];if(marker===0xd9||marker===0xda)break;if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;const n=b.readUInt16BE(p);if(n<2||p+n>b.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)&&n>=7)return {format:'jpeg',height:b.readUInt16BE(p+3),width:b.readUInt16BE(p+5)};p+=n;}
 }
 throw fail(415,'仅支持有效的 PNG、JPEG、WebP 或 GIF 图片');
}
function resize(image){
 const scale=Math.min(1,512/image.width,512/image.height),width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale));
 if(width===image.width&&height===image.height)return image;
 const data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const px=(x+0.5)*image.width/width-0.5,py=(y+0.5)*image.height/height-0.5,x0=Math.max(0,Math.floor(px)),y0=Math.max(0,Math.floor(py)),x1=Math.min(image.width-1,x0+1),y1=Math.min(image.height-1,y0+1),dx=Math.max(0,px-x0),dy=Math.max(0,py-y0),out=(y*width+x)*4;
  for(let c=0;c<4;c++){const a=image.data[(y0*image.width+x0)*4+c]*(1-dx)+image.data[(y0*image.width+x1)*4+c]*dx,b=image.data[(y1*image.width+x0)*4+c]*(1-dx)+image.data[(y1*image.width+x1)*4+c]*dx;data[out+c]=Math.round(a*(1-dy)+b*dy);}
 }
 return {data,width,height};
}
// Emscripten instances are shared by an isolate; serialize decoder work to bound
// memory rather than allowing concurrent requests to exhaust the 128 MiB heap.
let tail=Promise.resolve();
export function thumbnail(bytes){
 const run=tail.then(async()=>{
  const info=metadata(bytes);
  if(!info.width||!info.height||info.width*info.height>MAX_IMAGE_PIXELS)throw fail(413,'图片超过 Workers 单次处理上限：800 万像素');
  let image;
  try{
   if(info.format==='gif'){const gif=new GifReader(bytes);if(!gif.numFrames())throw Error('empty GIF');const data=new Uint8ClampedArray(gif.width*gif.height*4);gif.decodeAndBlitFrameRGBA(0,data);image={data,width:gif.width,height:gif.height};}
   else{
    const decoders={jpeg:[initJpeg,jpegWasm,jpegDecode],png:[initPng,pngWasm,pngDecode],webp:[initWebp,webpWasm,webpDecode]},[init,wasm,decode]=decoders[info.format];
    if(!formats.has(info.format))formats.set(info.format,init(wasm));await formats.get(info.format);image=await decode(bytes);
   }
   if(!image.width||!image.height||image.width*image.height>MAX_IMAGE_PIXELS)throw Error('invalid dimensions');
   encoder ||= simd().then(enabled=>initEncoder(enabled?simdEncoderWasm:encoderWasm));await encoder;
   const thumb=new Uint8Array(await webpEncode(resize(image),{quality:75}));
   return {...info,width:image.width,height:image.height,thumb};
  }catch(error){if(error.status)throw error;throw fail(415,'图片解码失败，请检查文件格式');}
 });
 tail=run.catch(()=>{});return run;
}
