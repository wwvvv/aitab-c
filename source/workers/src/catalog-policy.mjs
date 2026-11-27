import {retiredComponents} from '../../webos/ddli-lite/src/retired-components.mjs';
import {hasExternalIframe} from '../../webos/ddli-lite/src/external-iframe-components.mjs';

// PDF conversion and OCR share this backend-only native component. MediaBox
// and the other client-side editors remain available.
export const backendProcessingComponents=Object.freeze(['pdfConvert']);
export const unavailableComponents=Object.freeze([...new Set([...retiredComponents,...backendProcessingComponents])]);
export function isItabDestination(value){
 try{const host=new URL(value).hostname.toLowerCase().replace(/\.$/,'');return host==='itab.link'||host.endsWith('.itab.link');}
 catch{return false;}
}
const unavailable=new Set(unavailableComponents);
export const unavailableWidget=original=>unavailable.has(original?.component)||hasExternalIframe(original);
