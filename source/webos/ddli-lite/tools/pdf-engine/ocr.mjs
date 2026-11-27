import {imageSize} from 'image-size';
import {createWorker} from 'tesseract.js';
import {verifyOcrModels,ocrModelDirectory} from './ocr-models.mjs';
import {PdfEngineError,limits} from './engine.mjs';
const fail=(code,message)=>{throw new PdfEngineError(code,message);};
export async function recognizeImage(bytes){
 const png=bytes.length>=24&&Buffer.from(bytes.subarray(0,8)).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const bmp=bytes[0]===66&&bytes[1]===77;
 if(!png&&!jpg&&!bmp)fail('INVALID_IMAGE','OCR requires PNG, JPEG or BMP image bytes.');
 let size;try{size=imageSize(bytes);}catch{fail('INVALID_IMAGE','Invalid image header.');}
 if(!size.width||!size.height||size.width*size.height>limits.maxImagePixels)fail('LIMIT_EXCEEDED','Image exceeds 16 million pixels.');
 // Operator-only override for isolated tests, never supplied by an API request.
 let directory;
 try{directory=ocrModelDirectory();await verifyOcrModels(directory);}catch{fail('OCR_MODELS_UNAVAILABLE','Local OCR models are missing or changed.');}
 let worker;
 try{
  worker=await createWorker(['eng','chi_sim'],1,{langPath:directory,cacheMethod:'none',logger:()=>{},errorHandler:()=>{}});
  const {data}=await worker.recognize(Buffer.from(bytes));
  if(typeof data.text!=='string'||!data.text.trim())fail('NO_RECOGNIZED_TEXT','No text was recognized in this image.');
  const output=Buffer.from(data.text,'utf8');
  if(output.length>1024*1024)fail('LIMIT_EXCEEDED','OCR text exceeds 1 MiB.');
  return {bytes:new Uint8Array(output),filename:'recognized.txt',contentType:'text/plain; charset=utf-8'};
 }finally{await worker?.terminate();}
}
