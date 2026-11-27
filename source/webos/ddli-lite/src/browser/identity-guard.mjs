import {foreignLoginTransition,loginTransitionKey} from './login-selection.mjs';
export function createIdentityGuard({onMismatch=()=>{}}={}){
 let identity,blocked=false;
 return {
  bind(user){identity=user?.userId??null;blocked=false;},
  check(user){const next=user?.userId??null;if(foreignLoginTransition())throw Object.assign(Error('另一页面正在处理登录，请等待'),{status:409,code:'DDLI_ACCOUNT_TRANSITION'});if(identity===undefined)identity=next;if(blocked||next!==identity){if(!blocked){blocked=true;onMismatch();}throw Object.assign(Error('账号状态已变化，请重新加载页面'),{status:401,code:'DDLI_IDENTITY_CHANGED'});}},
  get identity(){return identity;},get blocked(){return blocked;}
 };
}
export const identityGuard=createIdentityGuard({onMismatch:()=>{
 if(typeof location!=='undefined'){document.documentElement.style.visibility='hidden';location.reload();}
}});
export function watchIdentity({target=window,storage=localStorage,guard=identityGuard,fetchImpl=fetch,doc=document,setTimer=setInterval,clearTimer=clearInterval}={}){
 let checking=false,stopped=false;
 const storageChanged=event=>{
  if(event.storageArea===storage&&event.key===loginTransitionKey&&event.newValue){doc.documentElement.style.visibility='hidden';target.location.reload();return;}
  if(event.storageArea!==storage||event.key!=='ddli2331-cache-owner')return;
  try{guard.check(event.newValue?{userId:event.newValue}:null);}catch{event.stopImmediatePropagation?.();}
 };
 const check=async()=>{
  if(checking||stopped||doc.visibilityState==='hidden')return;
  checking=true;
  try{const response=await fetchImpl('/dtab/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}});const body=await response.json();if(response.status===401)guard.check(null);else if(response.ok&&body.code===200&&body.data?.authenticated)guard.check(body.data.user);}catch{/* Offline is not an identity change. Writes still require session and CSRF. */}finally{checking=false;}
 };
 target.addEventListener('storage',storageChanged);target.addEventListener('focus',check);doc.addEventListener('visibilitychange',check);
 const timer=setTimer(check,30000);
 return ()=>{stopped=true;clearTimer(timer);target.removeEventListener('storage',storageChanged);target.removeEventListener('focus',check);doc.removeEventListener('visibilitychange',check);};
}
