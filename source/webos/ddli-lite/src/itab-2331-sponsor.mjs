import {createHash} from 'node:crypto';

export const sponsorModulePath='/chunks/sponsor-BVZs_rvG.js';
export function adaptItabSponsor(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!=='7f5dd06c80fb5d7a40f761c934efb044ec4b903ea771f947d21c5d36e47e5785')throw Error('ITAB_SPONSOR_MODULE_CHANGED');
  let source=bytes.toString();
  const replace=(before,after)=>{if(source.split(before).length!==2)throw Error('ITAB_SPONSOR_SEAM_CHANGED');source=source.replace(before,after);};
  replace('/sponsor/wechat-pay.webp','/ddli.cn/sponsor-wechat.png');
  replace('/sponsor/ali-pay.webp','/ddli.cn/sponsor-alipay.png');
  replace('打赏支持iTab新标签页','打赏支持 AiTab');
  replace('如果iTab对您有价值','如果 AiTab 对您有价值');
  replace(',t[4]||(t[4]=p("p",null,[p("a",{href:"https://www.itab.link/donate.html",target:"_blank",class:"mt10 f12 d-sub"},"iTab赞赏支出公示")],-1))','');
  return Buffer.from(source);
}
