import {fail} from './security.mjs';

// Parse dimensions from container headers without decoding attacker-controlled pixels.
export function imageInfo(bytes){
 const b=bytes, v=new DataView(b.buffer,b.byteOffset,b.byteLength), ascii=(i,n)=>String.fromCharCode(...b.subarray(i,i+n));
 let type,width,height;
 if(b.length>=24&&b[0]===137&&ascii(1,3)==='PNG'&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10&&ascii(12,4)==='IHDR'){
  type='image/png';width=v.getUint32(16);height=v.getUint32(20);
 }else if(b.length>=10&&(ascii(0,6)==='GIF87a'||ascii(0,6)==='GIF89a')){
  type='image/gif';width=v.getUint16(6,true);height=v.getUint16(8,true);
 }else if(b.length>=30&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WEBP'){
  type='image/webp';const kind=ascii(12,4);
  if(kind==='VP8X'){width=1+b[24]+(b[25]<<8)+(b[26]<<16);height=1+b[27]+(b[28]<<8)+(b[29]<<16);}
  else if(kind==='VP8 '&&b.length>=30&&b[23]===0x9d&&b[24]===1&&b[25]===0x2a){width=v.getUint16(26,true)&0x3fff;height=v.getUint16(28,true)&0x3fff;}
  else if(kind==='VP8L'&&b[20]===0x2f){const n=v.getUint32(21,true);width=(n&0x3fff)+1;height=((n>>>14)&0x3fff)+1;}
 }else if(b.length>=4&&b[0]===255&&b[1]===216){
  type='image/jpeg';let i=2;
  while(i+3<b.length){if(b[i++]!==255)break;while(i<b.length&&b[i]===255)i++;const marker=b[i++];if(marker===0xd9||marker===0xda)break;if(marker===0x01||(marker>=0xd0&&marker<=0xd7))continue;if(i+2>b.length)break;const len=v.getUint16(i);if(len<2||i+len>b.length)break;if((marker>=0xc0&&marker<=0xcf)&&![0xc4,0xc8,0xcc].includes(marker)&&len>=7){height=v.getUint16(i+3);width=v.getUint16(i+5);break;}i+=len;}
 }
 if(!type||!width||!height||width*height>100000000)throw fail(415,'图片格式或尺寸无效');
 return {type,width,height};
}
