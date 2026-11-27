import {createHash} from 'node:crypto';
export const websitePanelModulePath='/chunks/index-C3xmfr-9.js';
export function adaptItabWebsitePanel(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='d8d3d087a2a6573b9796d97c0bb246b0a9fb931acf938f40ba583d79f2d56b1f')throw Error('ITAB_WEBSITE_PANEL_CHANGED');
 const source=bytes.toString(),before='url:"/website/list",ref_key:"iconListRef"';
 const telemetry='e._id&&X({_id:e._id}),e.src=';
 if(source.split(before).length!==2||source.split(telemetry).length!==2)throw Error('ITAB_WEBSITE_PANEL_SEAM_CHANGED');
 // Only this public list bypasses the native ten-hour IndexedDB cache. Never
 // clear personal caches or let old upstream catalog cards hide DDLI changes.
 // DDLI does not collect the upstream website-use counter. Keep the original
 // card-to-personal-desktop copy untouched, without an unsupported stats call.
 let adapted=source.replace(before,'url:"/website/list",cache:!1,ref_key:"iconListRef"').replace(telemetry,'e.src=');
 const changes=[['url:"widget/list","custom-class"','url:"widget/list",cache:!1,"custom-class"'],['t=await Ye.getItem(a);l.randomList','t={data:[],isExp:!0};l.randomList'],['t.length&&Ye.set(a,t,432e5)','void 0'],['((e={})=>{Re.get("/widget/downCount",{params:e})})({_id:e._id});','void 0;']];
 for(const [from,to] of changes){const count=adapted.split(from).length-1;if(count!==(from.startsWith('url:')?2:1))throw Error('ITAB_WIDGET_CATALOG_SEAM_CHANGED');adapted=adapted.split(from).join(to);}
 return Buffer.from(adapted);
}
