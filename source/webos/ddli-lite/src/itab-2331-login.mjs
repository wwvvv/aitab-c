import { createHash } from 'node:crypto';
export const loginModulePath = '/chunks/create_login-dQijezXJ.js';
const digest = '62adc57a0752bfcd3db8bc125157f963060c470aa67582f56a42bb75ec5d2a85';
function once(source, before, after) {
  if (source.split(before).length !== 2) throw Error('ITAB_LOGIN_SEAM_CHANGED');
  return source.replace(before, after);
}
export function adaptItabLoginModule(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('ITAB_LOGIN_MODULE_CHANGED');
  let source = bytes.toString('utf8');
  source = once(source, 'c=p("scan")', 'c=p("email")');
  source = once(source, 'data:[{name:"扫码登录",id:"scan",icon:"IconQrcode"},{name:"手机登录",id:"phone",icon:"IconDeviceMobile"},{name:"密码登录",id:"email",icon:"IconKey"}]', 'data:[{name:"账号登录",id:"email",icon:"IconKey"}]');
  source = once(source, 'top:"10vh",class:"login-dialog"', '"align-center":!0,class:"login-dialog"');
  source = once(source, '"close-on-press-escape":!1,"close-on-click-modal":!1', '"close-on-press-escape":!0,"close-on-click-modal":!0');
  source = once(source, 'e.email=f.email,e.type=f.email.indexOf("@")>-1?"email":"phone",e.from="itab",e.password=A(f.password),e.t=(new Date).getTime()', 'e.username=f.email,e.password=f.password');
  const start = source.indexOf('function x(e,a,l){if(!a)return l();');
  const end = source.indexOf('return(e,a)=>{const l=F,p=I,m=C;',start);
  if (start < 0 || end < start) throw Error('ITAB_LOGIN_VALIDATOR_CHANGED');
  source = source.slice(0,start) + 'function x(e,a,l){return /^[a-zA-Z0-9_]{3,24}$/.test(a)?l():l(new Error("用户名须为3至24位字母、数字或下划线"))}' + source.slice(end);
  source = once(source, 'placeholder:"请输入手机号或邮箱"', 'placeholder:"请输入用户名"');
  source = once(source, 'placeholder:"请输入用户名"', '"aria-label":"用户名",autocomplete:"username",placeholder:"请输入用户名"');
  source = once(source, 'type:"password",modelValue:r(f).password', 'type:"password","aria-label":"密码",autocomplete:"current-password",modelValue:r(f).password');
  source = once(source, 'maxlength:"20"', 'maxlength:"72"');
  source = source.replaceAll('请输入6-18位密码','请输入密码');
  source = once(source, '欢迎登录您的iTab', '登录 AiTab');
  source = once(source, '"register"==e.type?"欢迎注册iTab":"忘记密码"', '"register"==e.type?"注册 AiTab":"忘记密码"');
  // Keep the existing password form; do not mount unrelated account providers.
  source = once(source, 'x(t(Te,{onLoginThird:_},null,512),[[w,"login"==l.value]])', 'v("",!0)');
  source = once(source, 'd("div",Ge,[t(L,{style:{"--height":"40px","--active-bg":"rgba(var(--alpha-color))","--active-color":"rgba(var(--alpha-bg))","--padding":"0 18px"},modelValue:c.value,"onUpdate:modelValue":a[0]||(a[0]=e=>c.value=e),data:[{name:"账号登录",id:"email",icon:"IconKey"}]},{row:i(({row:e})=>[d("div",Je,[d("i",Ne,[(s(),f(k(e.icon)))]),u(" "+m(e.name),1)])]),_:1},8,["modelValue"])])', 'v("",!0)');
  source = once(source, 'ye={class:"ar",style:{margin:"-15px 0 10px 0"}}', 'ye={class:"ar",style:{margin:"0 0 12px 0"}}');
  const policyStart = source.indexOf('d("div",aa,[a[9]');
  const policyEnd = source.indexOf('t(Xe,{modelValue:g.value',policyStart);
  if (policyStart < 0 || policyEnd < policyStart) throw Error('ITAB_LOGIN_POLICY_CHANGED');
  source = source.slice(0,policyStart) + 'd("p",{class:"login-user-policy px-4 text-xs text-center"},[u("登录和注册都代表同意AiTab的"),d("a",{class:"d-main"},"用户协议"),u("和"),d("a",{class:"d-main"},"隐私政策")]),' + source.slice(policyEnd);
  source=once(source,'g=a({loading:!1,isInputPass:!1})','g=a({loading:!1,isInputPass:!1,registrationOpen:!1,registering:!1})');
  source=once(source,';function x(e,a,l){',';import("/ddli.cn/registration.mjs").then(({registrationStatus})=>registrationStatus()).then(open=>{g.registrationOpen=open});function x(e,a,l){');
  source=once(source,'E(e).then(e=>{200==e.code&&v("loginSuccess",e)}).finally(', '(g.registering?import("/ddli.cn/native-bridge.mjs").then(({nativeBridge})=>nativeBridge.request("/user/register",e)):E(e)).then(e=>{200==e.code&&v("loginSuccess",e)}).catch(error=>q.error(error.status===403?"注册暂未开放，请联系管理员":error.message||"操作失败，请重试")).finally(');
  source=once(source,'d("div",ye,[d("a",{class:"d-main f12 cursor-pointer",onClick:a[4]||(a[4]=e=>{v("findPassHandle")})},"忘记密码")])','d("div",ye,[g.registrationOpen?d("a",{class:"d-main f12 cursor-pointer",onClick:()=>{g.registering=!g.registering;f.password=""}},g.registering?"返回登录":"注册新账号"):v("",!0)],512)');
  source=once(source,'default:i(()=>a[6]||(a[6]=[u("立即登录")])),_:1,__:[6]','default:i(()=>[u(g.registering?"注册并登录":"立即登录")]),_:1');
  source=once(source,'onBlur:a[3]||(a[3]=e=>g.isInputPass=!1),placeholder:"请输入密码"','onBlur:a[3]||(a[3]=e=>g.isInputPass=!1),placeholder:g.registering?"注册密码至少8个字符，最多72字节":"请输入密码"');
  source=once(source,'ref_key:"refLoginForm",ref:h,"label-position":"right"','ref_key:"refLoginForm",ref:h,"label-position":"right","data-registration-open":g.registrationOpen,"data-registering":g.registering');
  const formStart=source.indexOf('xe={__name:"emgilLogin"'),formEnd=source.indexOf(',we={class:',formStart);
  if(formStart<0||formEnd<formStart)throw Error('ITAB_LOGIN_FORM_CHANGED');
  let form=source.slice(formStart,formEnd);
  form=once(form,'"注册密码至少8个字符，最多72字节":"请输入密码"},null,8,["prefix-icon","modelValue"]','"注册密码至少8个字符，最多72字节":"请输入密码"},null,8,["prefix-icon","modelValue","placeholder"]');
  form=once(form,']),_:1},8,["model"])',']),_:2},1032,["model","data-registration-open","data-registering"])');
  source=source.slice(0,formStart)+form+source.slice(formEnd);
  const successStart=source.indexOf('const _=e=>{e.token&&(function(e)');
  const successEnd=source.indexOf(';function V(){a.onClose()}',successStart);
  if(successStart<0||successEnd<successStart)throw Error('ITAB_LOGIN_SUCCESS_CHANGED');
  // Reload immediately after committing the selection so no previous identity's
  // in-memory native stores can be synchronized under the new account.
  source=source.slice(0,successStart)+'const _=e=>{if(e.token){h.value=e.data||{};Z.set("token",e.token);Z.set("asyncTime",e.data.aitabAsyncTime);try{V(true)}finally{location.reload()}}}'+source.slice(successEnd);
  source=once(source,'function V(){a.onClose()}','function V(signed){a.onClose(signed===true)}');
  source=once(source,'oa=e=>{const a=V(sa,{modelValue:!0,type:e,onClose:()=>{setTimeout(()=>{j(null,document.body)},300)}});j(a,document.body)}',
   'DDLI_LOGIN={active:false},oa=(e,{onCancel,onSuccess}={})=>{if(DDLI_LOGIN.active)return false;const focus=document.activeElement;let closing=false;const a=V(sa,{modelValue:!0,type:e,onClose:signed=>{if(closing)return;closing=true;setTimeout(()=>{j(null,document.body);DDLI_LOGIN.active=false;if(signed!==true&&focus?.isConnected)focus.focus()},300);if(signed===true)onSuccess?.();else onCancel?.()}});j(a,document.body);DDLI_LOGIN.active=true;return true}');
  // The account bridge owns the decision. Reuse the original selectData
  // component for both login and a conflict discovered on an open desktop.
  source=once(source,',g=p(!1),h=X();let y=null;const _=e=>',',h=X();const _=e=>');
  source=once(source,'function j(e){h.value=y.data||{},Z.set("token",y.token),2==e?(ce(null,null,!0),pe(null,y.itabAsyncTime)):me(null,!0,!0),g.value=!1,V()}','');
  source=once(source,',t(Xe,{modelValue:g.value,"onUpdate:modelValue":a[5]||(a[5]=e=>g.value=e),onSubmit:j},null,8,["modelValue"])','');
  source=once(source,'Xe={__name:"selectData",emits:', 'Xe={__name:"selectData",props:{allowLocal:Boolean},emits:');
  source=once(source,'l.value=e),label:1','l.value=e),name:"account-data",disabled:!e.allowLocal,label:1');
  source=once(source,'l.value=e),label:2','l.value=e),name:"account-data",label:2');
  source=once(source,'a[6]||(a[6]=d("p",{class:"f12 d-sub ac"}," 检测到云端数据和本地数据不一致，请选择使用其中某一项数据 ",-1))','d("p",{class:"f12 d-sub ac","aria-live":"polite"},!e.allowLocal?"本地数据属于其他账号，只能使用云端数据。":l.value===1?"确认后，本地数据将替换云端数据。":"确认后，云端数据将替换本地数据。",1)');
  source=once(source,'export{oa as default}','export{oa as default,Xe as AccountDataChoice}');
  return Buffer.from(source);
}






