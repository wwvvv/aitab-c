import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {resolveAppFrame} from '/ddli.cn/external-iframe-components.mjs';
import {createIdentityApi} from '/ddli.cn/identity-api.mjs';
import {createApiClient} from '/ddli.cn/api-client.mjs';
import {zipStorage} from './zip-storage.mjs';

const fail=()=>h('div',{role:'status',style:{padding:'16px'}},'应用失效');
const validAppId=value=>typeof value==='string' && /^[a-z][a-z0-9.-]{2,95}$/.test(value);
const storageMethods=new Set(['setStorage','getStorage','getStorageInfo','removeStorage','clearStorage']);
const servicePaths=Object.freeze({addCloudStorage:'cloud/add',updateCloudStorage:'cloud/update',queryCloudStorage:'cloud/query',removeCloudStorage:'cloud/remove',submitScore:'rank/submit',getRankList:'rank/list',getMyRank:'rank/me',generateText:'ai/generate'});
function validRuntimeUrl(value,origin,appId){
 try{
  const url=new URL(value),version=url.pathname.split('/')[2];
  const loopback=u=>u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname);
  if(origin!=='https://app.aitab.de'&&!(loopback(new URL(location.href))&&loopback(url)))return false;
  return url.origin!==location.origin && url.origin===origin && /^\d+\.\d+\.\d+$/.test(version) && value===origin+'/'+appId+'/'+version+'/';
 }catch{return false;}
}
function frameOptions(el){
 const w=el.clientWidth,h=el.clientHeight;
 return {miniToolEnv:{buildVersion:1,windowInfo:{pixelRatio:devicePixelRatio,screenWidth:screen.width,screenHeight:screen.height,windowWidth:w,windowHeight:h,statusBarHeight:0,screenTop:el.getBoundingClientRect().top,safeArea:{left:0,top:0,right:w,bottom:h,width:w,height:h},gestureArea:{left:0,top:0,right:0,bottom:0,width:0,height:0},menuButtons:{back:null,me:null,share:null,capsule:null}}}};
}
export default {
 name:'RestoredToolFrame',
 props:{component:String,iframeSrc:String,row:Object},
 data(){return {zip:{state:'loading',src:'',token:''},zipSession:0};},
 mounted(){if(this.row?.zipAppId)this.startZip(this.row.zipAppId);},
 beforeUnmount(){this.zipSession++;if(this.zip.message)window.removeEventListener('message',this.zip.message);},
 watch:{'row.zipAppId'(value){if(this.zip.message)window.removeEventListener('message',this.zip.message);if(value)this.startZip(value);else{this.zipSession++;this.zip={state:'idle',src:'',token:''};}}},
 methods:{
  async startZip(appId){
   const session=++this.zipSession;this.zip={state:'loading',src:'',token:''};
   try{
    if(!validAppId(appId))throw Error('invalid app');
    const identity=await createIdentityApi().session();
    if(session!==this.zipSession)return;
    const {platform}=createApiClient();
    const ticket=await platform('/runtime/tickets',{method:'POST',csrfToken:identity.csrfToken,input:{appId,device:'desktop'}});
    if(session!==this.zipSession)return;
    if(ticket?.appId!==appId||typeof ticket.ticketId!=='string'||typeof ticket.secret!=='string'||typeof ticket.runtimeOrigin!=='string')throw Error('invalid ticket');
    const consumed=await platform('/runtime/tickets/'+encodeURIComponent(ticket.ticketId)+'/consume',{method:'POST',csrfToken:identity.csrfToken,input:{secret:ticket.secret,runtimeOrigin:ticket.runtimeOrigin}});
    if(session!==this.zipSession)return;
    if(consumed?.appId!==appId||typeof consumed.releaseId!=='string'||typeof consumed.sessionId!=='string'||typeof consumed.bridgeNonce!=='string'||consumed.runtimeOrigin!==ticket.runtimeOrigin||consumed.framePolicy?.sandbox!=='allow-scripts'||!consumed.framePolicy.frameAncestors?.includes(window.location.origin)||!validRuntimeUrl(consumed.entryUrl,ticket.runtimeOrigin,appId))throw Error('invalid runtime');
    const version=decodeURIComponent(new URL(consumed.entryUrl).pathname.split('/').filter(Boolean)[1]);
    const frameToken=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
    const services=consumed.services===true&&typeof consumed.runtimeServiceProof==='string';
    const ai=services&&consumed.ai===true;
    const message=event=>{
     if(event.source!==this.$refs.zipFrame?.contentWindow||event.origin!=='null'||event.data?.aitab!==1)return;
     const {method,args}=event.data;
     if(method==='aitab.hello'){
      event.source.postMessage({aitab:1,method:'aitab.init',args:{sdkVersion:1,appId,version,launchOptions:frameOptions(this.$refs.zipFrame),frameToken,services,ai}},'*');return;
     }
     const {id}=event.data;
     const online=services&&Object.hasOwn(servicePaths,method)&&(method!=='generateText'||ai);
     if(event.data.frameToken!==frameToken||typeof id!=='string'||(!online&&!storageMethods.has(method)))return;
     const current=()=>session===this.zipSession && event.source===this.$refs.zipFrame?.contentWindow;
     const verify=async()=>{const now=await createIdentityApi().session();if(!current()||now.user.userId!==identity.user.userId||now.csrfToken!==identity.csrfToken)throw Error('登录状态已变更');};
     void (async()=>{try{
      await verify();let data;
      if(online){
       const result=await platform('/runtime/'+servicePaths[method],{method:'POST',csrfToken:identity.csrfToken,input:{...args,appId,releaseId:consumed.releaseId,sessionId:consumed.sessionId,mode:'published',runtimeServiceProof:consumed.runtimeServiceProof}});
       if(result?.ok!==true)throw Error('运行服务未返回结果');
       data=Array.isArray(result.data)?{data:result.data}:result.data;
      }else data=await zipStorage(identity.user.userId,appId,method,args);
      await verify();event.source.postMessage({aitab:1,id,ok:true,data},'*');
     }catch(error){if(current())event.source.postMessage({aitab:1,id,ok:false,err:{errMsg:method+':fail '+error.message,...(error.code!==undefined?{errCode:error.code}:{})}},'*');}})();
    };
    this.zip={state:'ready',src:consumed.entryUrl,token:frameToken,message};
    window.addEventListener('message',message);
   }catch{if(session===this.zipSession)this.zip={state:'error',src:'',token:''};}
  }
 },
 render(){
  if(this.row?.zipAppId){
   if(this.zip.state!=='ready')return fail();
   return h('iframe',{ref:'zipFrame',key:this.zip.token,src:this.zip.src,title:'应用',class:'w-full h-full',style:{width:'100%',height:'100%',border:'0'},sandbox:'allow-scripts',referrerpolicy:'no-referrer'});
  }
  const frame=resolveAppFrame(this.component,this.iframeSrc);
  if(!frame)return fail();
  const props={src:frame.src,title:'应用',class:'w-full h-full',style:{width:'100%',height:'100%',border:'0'}};
  if(frame.kind==='external'){props.sandbox='allow-scripts allow-forms';props.referrerpolicy='no-referrer';}
  else props.referrerpolicy='same-origin';
  return h('iframe',props);
 }
};
