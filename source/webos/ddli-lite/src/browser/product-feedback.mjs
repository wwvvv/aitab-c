import {W as h,y as createVNode,as as render} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';
import {e as Button,a as Input,c as Select,d as Option} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {productVersion} from '/ddli.cn/product-version.mjs';

let mounted=null;
const Feedback={
 name:'ProductFeedback',
 data(){return {visible:true,category:'bug',content:'',contact:'',requestId:crypto.randomUUID(),busy:false,loadingChallenge:false,challenge:'',image:'',answer:'',verification:'',generation:0,headerHeight:0,error:'',success:false};},
 mounted(){
  this.$nextTick(()=>{if(this.disposed)return;const header=this.$refs.formBody?.closest('.d-dialog')?.querySelector('.d-dialog-header');if(header){this.headerObserver=new ResizeObserver(()=>{this.headerHeight=header.offsetHeight;});this.headerObserver.observe(header);this.headerHeight=header.offsetHeight;}});
  this.loadChallenge();
 },
 beforeUnmount(){this.disposed=true;this.generation++;this.headerObserver?.disconnect();},
 methods:{
  async post(path,body){
   const response=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(body)});
   const result=await response.json();
   if(!response.ok||result.code!==200){const error=Error('请求失败，请重试');error.status=response.status;throw error;}
   return result.data;
  },
  async loadChallenge(){
   const generation=++this.generation;
   if(this.verification)this.requestId=crypto.randomUUID();
   this.challenge='';this.image='';this.answer='';this.verification='';this.loadingChallenge=true;
   try{
    const data=await this.post('/dtab/feedback/challenge',{});
    if(this.disposed||generation!==this.generation)return;
    if(!data?.challenge||!data?.image)throw Error('获取验证码失败，请重试');
    this.challenge=data.challenge;this.image=data.image;
   }catch(error){if(!this.disposed&&generation===this.generation)this.error='获取验证码失败，请重试';}
   finally{if(!this.disposed&&generation===this.generation)this.loadingChallenge=false;}
  },
  changed(key,value){
   if(this[key]===value)return;
   const hadVerification=!!this.verification;
   this[key]=value;this.requestId=crypto.randomUUID();this.verification='';this.error='';this.success=false;
   if(hadVerification)this.loadChallenge();
  },
  changedAnswer(value){
   if(this.answer===value)return;
   if(this.verification){this.loadChallenge();return;}
   this.answer=value;this.error='';
  },
  async submit(){
   if(this.busy||this.loadingChallenge)return;
   const content=this.content.trim(),contact=this.contact.trim(),answer=this.answer.trim();
   if(!content){this.error='请填写反馈内容';return;}
   if(!contact){this.error='请填写联系方式';return;}
   if(content.length>4000||contact.length>200){this.error='反馈内容或联系方式过长';return;}
   if(!this.verification&&!/^[a-z]{5}$/i.test(answer)){this.error='请输入五位字母验证码';return;}
   if(!this.verification&&!this.challenge){this.error='请先获取验证码';return;}
   this.busy=true;this.error='';this.success=false;
   try{
    if(!this.verification){
     try{
      const data=await this.post('/dtab/feedback/verify',{challenge:this.challenge,answer});
      if(this.disposed)return;
      if(!data?.verification)throw Error('验证失败，请重试');
      this.verification=data.verification;
     }catch(error){
      if(this.disposed)return;
      if(error.status===400||error.status===403){this.error='验证码错误或已失效，请重试';this.loadChallenge();}
      else this.error='验证失败，请重试';
      return;
     }
    }
    const data=await this.post('/dtab/feedback',{requestId:this.requestId,category:this.category,content,contact,version:productVersion,verification:this.verification});
    if(this.disposed)return;
    if(!data?.id||!data?.createdAt)throw Error('提交失败，请重试');
    this.success=true;this.content='';this.contact='';this.requestId=crypto.randomUUID();this.loadChallenge();
   }catch(error){
    if(this.disposed)return;
    this.error=error.status===403?'验证码已失效，请重试':'提交失败，请重试';
    if(error.status===403)this.loadChallenge();
   }finally{if(!this.disposed)this.busy=false;}
  }
 },
 render(){
  const field=(label,control)=>h('div',{style:{display:'block',marginBottom:'16px'}},[h('span',{style:{display:'block',marginBottom:'6px'}},label),control]);
  return h(Dialog,{title:'产品反馈',width:'min(560px,94vw)',height:'580px',fullscreenBtn:false,openWindow:false,destroyOnClose:true,modelValue:this.visible,'onUpdate:modelValue':value=>{this.visible=value;},onClosed:()=>this.$emit('closed')},{default:()=>h('div',{ref:'formBody',style:{padding:`${this.headerHeight+16}px 20px 20px`,background:'var(--el-bg-color)',color:'var(--el-text-color-primary)',overflowY:'auto',height:'100%',boxSizing:'border-box'}},[
   field('类型',h(Select,{modelValue:this.category,'onUpdate:modelValue':value=>this.changed('category',value),disabled:this.busy,style:{width:'100%'},'aria-label':'反馈类型'},{default:()=>[h(Option,{label:'问题',value:'bug'}),h(Option,{label:'建议',value:'suggestion'}),h(Option,{label:'其他',value:'other'})]})),
   field('内容',h(Input,{modelValue:this.content,'onUpdate:modelValue':value=>this.changed('content',value),type:'textarea',rows:6,maxlength:4000,showWordLimit:true,disabled:this.busy,placeholder:'请描述遇到的问题或建议','aria-label':'反馈内容'})),
   field('联系方式',h(Input,{modelValue:this.contact,'onUpdate:modelValue':value=>this.changed('contact',value),maxlength:200,disabled:this.busy,placeholder:'邮箱或其他联系方式','aria-label':'联系方式'})),
   field('验证码',h('div',{style:{display:'flex',alignItems:'center',gap:'12px'}},[
    h(Input,{modelValue:this.answer,'onUpdate:modelValue':this.changedAnswer,maxlength:5,disabled:this.busy||this.loadingChallenge,placeholder:'请输入验证码','aria-label':'验证码',style:{flex:'1',minWidth:'0'}}),
    h(Button,{onClick:()=>{this.error='';this.loadChallenge();},disabled:this.busy||this.loadingChallenge,loading:this.loadingChallenge,'aria-label':'更换验证码',style:{flex:'none',width:'120px',height:'42px',padding:'0',overflow:'hidden'}},{default:()=>this.image?h('img',{src:this.image,alt:'图形验证码',style:{display:'block',width:'118px',height:'40px'}}):'获取验证码'})
   ])),
   this.error?h('p',{role:'alert',style:{margin:'0 0 12px',color:'var(--el-color-danger)'}},this.error):null,
   this.success?h('p',{role:'status',style:{margin:'0 0 12px',color:'var(--el-color-success)'}},'已提交'):null,
   h(Button,{type:'primary',loading:this.busy,disabled:this.loadingChallenge,onClick:this.submit},()=> '提交反馈')
  ])});
 }
};

export function openFeedback(){
 if(mounted)return;
 const trigger=document.activeElement,container=document.createElement('div');
 document.body.appendChild(container);mounted=container;
 const close=()=>{if(mounted!==container)return;render(null,container);container.remove();mounted=null;if(trigger?.isConnected)trigger.focus?.();};
 render(createVNode(Feedback,{onClosed:close}),container);
}

