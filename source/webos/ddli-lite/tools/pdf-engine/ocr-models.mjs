import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
const packagePaths={eng:require.resolve('@tesseract.js-data/eng'),chi_sim:require.resolve('@tesseract.js-data/chi_sim')};
export const modelHashes=Object.freeze({eng:'45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',chi_sim:'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c'});
function verified(code,bytes){if(createHash('sha256').update(bytes).digest('hex')!==modelHashes[code])throw Error('OCR model integrity mismatch');return bytes;}
// Build/test helper only. Requests never invoke this or write model files.
export async function prepareOcrModels(directory){
 await mkdir(directory,{recursive:true});
 for(const code of Object.keys(modelHashes)){
  const bytes=verified(code,await readFile(join(dirname(packagePaths[code]),'4.0.0_best_int',code+'.traineddata.gz')));
  await writeFile(join(directory,code+'.traineddata.gz'),bytes);
 }
}
export async function verifyOcrModels(directory){
 for(const code of Object.keys(modelHashes))verified(code,await readFile(join(directory,code+'.traineddata.gz')));
}

export function ocrModelDirectory(){
 const directory=process.env.DDLI_OCR_MODELS_DIR||join(dirname(fileURLToPath(import.meta.url)),'models');
 if(!isAbsolute(directory))throw Error('OCR models require an absolute local directory');return directory;
}
