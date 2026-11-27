import {identityGuard} from './identity-guard.mjs';

class ProfileError extends Error {}
function profileError(error,fallback){
 if(error instanceof ProfileError)return error.message;
 if(error?.code==='DDLI_ACCOUNT_TRANSITION')return '另一页面正在处理登录，请等待';
 if(error?.code==='DDLI_IDENTITY_CHANGED')return '账号状态已变化，请重新加载页面';
 if(error?.code==='DDLI_LOGOUT_SAVE_PENDING')return '退出前同步未完成，请保留当前页面，待同步完成后重试。';
 if(error?.code==='DDLI_DELETE_FILES')return '请先删除或清理账号中的文件及其引用；如仍无法注销，请联系管理员';
 if(error?.code==='DDLI_DELETE_FORBIDDEN')return '无法注销账号，请确认账号权限和登录状态';
 if(error?.code==='DDLI_DELETE_PASSWORD')return '当前密码不正确或不符合要求，请重新输入';
 return fallback;
}

// Each mutation is bound to the mounted account and a freshly read CSRF token.
export async function profileRequest(identity,action,body,{fetchImpl=fetch,guard=identityGuard}={}){
 const options={credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}};
 async function readSession(){
  const response=await fetchImpl('/dtab/auth/session',options),payload=await response.json();
  if(response.status===401||(response.ok&&payload.code===200&&!payload.data?.authenticated))throw new ProfileError('登录状态已变化，请刷新页面');
  if(!response.ok||payload.code!==200)throw Error('Session request failed');
  guard.check(payload.data.user);
  if(payload.data.user.userId!==identity)throw new ProfileError('账号已切换，请重新打开个人信息');
  return payload.data;
 }
 const session=await readSession();
 if(action==='read')return session.user;
 if(!['profile','password'].includes(action))throw Error('不支持的账号操作');
 const response=await fetchImpl('/dtab/auth/'+action,{...options,method:'POST',headers:{...options.headers,'Content-Type':'application/json','X-Dtab-CSRF':session.csrfToken},body:JSON.stringify(body)});
 const payload=await response.json();
 if(!response.ok||payload.code!==200){
  if(response.status===429)throw new ProfileError('操作过于频繁，请稍后再试');
  if(response.status===401)throw new ProfileError('登录状态已变化，请刷新页面');
  if(response.status===400)throw new ProfileError(action==='password'?'当前密码不正确，或新密码不符合要求':'昵称或头像不符合要求');
  throw new ProfileError('保存失败，请重试');
 }
 if(action==='password')return null;
 const current=await readSession();
 return current.user;
}

// The server accepts PNGs up to 32 KiB; shrinking also bounds decoded images.
async function avatarDataUrl(file){
 if(!file||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type))throw new ProfileError('请选择 PNG、JPEG、WebP 或 GIF 图片');
 if(file.size>10*1024*1024)throw new ProfileError('图片不能超过 10 MiB，请选择较小的图片');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new ProfileError('无法读取图片，请选择其他图片'));image.src=url});
  if(!image.naturalWidth||!image.naturalHeight)throw new ProfileError('图片尺寸无效');
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  if(!context)throw new ProfileError('浏览器无法处理图片');
  const side=Math.min(image.naturalWidth,image.naturalHeight);
  const x=(image.naturalWidth-side)/2,y=(image.naturalHeight-side)/2;
  for(let size=128;size>=16;size=Math.floor(size*0.8)){
   canvas.width=size;canvas.height=size;
   context.clearRect(0,0,size,size);
   context.drawImage(image,x,y,side,side,0,0,size,size);
   const result=canvas.toDataURL('image/png');
   if(result.startsWith('data:image/png;base64,')&&result.length<=43714){
    const encoded=result.slice(22);
    const bytes=encoded.length/4*3-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
    if(bytes<=32768)return result;
   }
  }
  throw new ProfileError('图片处理后仍然过大，请选择其他图片');
 }finally{URL.revokeObjectURL(url)}
}

export function createProfileComponent(h,Button,Input,controls){
 return {
  props:{identity:String},emits:['updated'],
  data(){return {user:null,nickname:'',editor:'',currentPassword:'',newPassword:'',confirmPassword:'',deletePassword:'',busy:false,message:'',error:'',generation:0}},
  mounted(){this.load()},beforeUnmount(){this.generation++},
  watch:{identity(){this.generation++;this.user=null;this.editor='';this.busy=false;this.clearPasswords();this.load()}},
  methods:{
   clearPasswords(){this.currentPassword='';this.newPassword='';this.confirmPassword='';this.deletePassword=''},
   openEditor(editor){this.clearPasswords();this.nickname=this.user.nickname||this.user.username;this.message='';this.error='';this.editor=editor},
   closeEditor(){this.clearPasswords();this.error='';this.editor=''},
   async load(){
    const generation=++this.generation;this.error='';
    try{const user=await profileRequest(this.identity,'read');if(generation!==this.generation)return;this.user=user;this.nickname=user.nickname||user.username}
    catch(error){if(generation===this.generation)this.error=profileError(error,'个人信息加载失败，请重试')}
   },
   async uploadAvatar(upload){
    const file=upload.raw;this.$refs.avatarFile?.clearFiles();
    if(!file||this.busy)return;
    this.busy=true;this.error='';this.message='';const generation=this.generation,identity=this.identity;
    try{
     const avatar=await avatarDataUrl(file);
     if(generation!==this.generation)return;
     const user=await profileRequest(identity,'profile',{avatar});
     if(generation!==this.generation)return;
     this.user=user;this.message='头像已保存';this.$emit('updated',user);
    }catch(error){if(generation===this.generation)this.error=profileError(error,'头像上传失败，请重试')}
    finally{if(generation===this.generation)this.busy=false}
   },
   async saveNickname(event){
    event?.preventDefault();if(this.busy)return;
    const nickname=this.nickname.trim();
    if(!nickname||nickname.length>12||/[\u0000-\u001f\u007f]/.test(nickname)){this.error=nickname?'昵称最多12个字符，不能含控制字符':'昵称不能为空';return}
    this.busy=true;this.error='';this.message='';const generation=this.generation;
    try{const user=await profileRequest(this.identity,'profile',{nickname});if(generation!==this.generation)return;this.user=user;this.nickname=user.nickname;this.closeEditor();this.message='昵称已保存';this.$emit('updated',user)}
    catch(error){if(generation===this.generation)this.error=profileError(error,'昵称保存失败，请重试')}
    finally{if(generation===this.generation)this.busy=false}
   },
   async savePassword(event){
    event.preventDefault();if(this.busy)return;
    if(this.newPassword!==this.confirmPassword){this.error='两次输入的新密码不一致';return}
    if(this.newPassword.length<8||new TextEncoder().encode(this.newPassword).length>72||this.newPassword.includes('\0')){this.error='新密码至少8个字符，最多72字节';return}
    this.busy=true;this.error='';this.message='';const generation=this.generation,identity=this.identity;
    try{
     const {createHistoryPoint}=await import('./history-ui.mjs');
     await createHistoryPoint();
     if(generation!==this.generation)throw Error('账号已切换');
     await profileRequest(identity,'password',{currentPassword:this.currentPassword,newPassword:this.newPassword});
     this.clearPasswords();location.reload();
    }catch(error){if(generation===this.generation)this.error=profileError(error,'修改未完成，请核对登录状态后重试')}
    finally{if(generation===this.generation)this.busy=false}
   },
   async deleteAccount(event){
    event.preventDefault();if(this.busy)return;
    if(!this.deletePassword){this.error='请输入当前密码';return}
    this.busy=true;this.error='';this.message='';const generation=this.generation,identity=this.identity;
    try{
     const {deleteAccountWithPendingSaves}=await import('./history-ui.mjs');
     if(generation!==this.generation)return;
     await deleteAccountWithPendingSaves(identity,this.deletePassword);
     this.clearPasswords();location.reload();
    }catch(error){if(generation===this.generation)this.error=profileError(error,'注销未完成，请核对登录状态后重试')}
    finally{if(generation===this.generation)this.busy=false}
   },
  },
  render(){
  const button=(text,action,extra={})=>h(Button,{text:true,disabled:this.busy,onClick:action,...extra},()=>text);
  const row=(label,value,action)=>h('div',{class:'ddli-profile-row'},[h('span',{class:'ddli-settings-card-desc'},label+'：'),h('span',{class:'ddli-profile-value'},value),action]);
  const field=(label,key,autocomplete)=>h(controls.FormItem,null,()=>h(Input,{modelValue:this[key],'onUpdate:modelValue':value=>{this[key]=value;this.error=''},type:'password',showPassword:true,required:true,disabled:this.busy,placeholder:label,'aria-label':label,autocomplete}));
  const nick=this.editor==='nickname',deleting=this.editor==='delete',title=nick?'更改用户昵称':deleting?'确认注销账号':'更改密码';
  return h('section',{class:'setting-panel ddli-settings-card ddli-profile','aria-busy':this.busy},[
   this.user?h('div',null,[
    h('header',{class:'my-2 flex items-center justify-between'},[
     h(controls.Upload,{class:'ddli-profile-upload',ref:'avatarFile',action:'',autoUpload:false,showFileList:false,disabled:this.busy,onChange:this.uploadAvatar,accept:'image/png,image/jpeg,image/webp,image/gif'},{
      default:()=>h('span',{class:'ddli-profile-avatar',role:'img','aria-label':'上传头像'},[
       h(controls.Avatar,{size:40,src:this.user.avatar||undefined,'aria-hidden':'true'}),
       h('span',{class:'ddli-profile-avatar-edit','aria-hidden':'true'},[h(controls.Pencil,{size:18})])
      ])
     }),
     h(controls.Popover,{ref:'accountMenu',trigger:'click',placement:'bottom-start'},{
      reference:()=>h(Button,{text:true,circle:true,disabled:this.busy,class:'ddli-profile-more','aria-label':'账号操作'},()=>h(controls.Dots,{size:24,'aria-hidden':'true'})),
      default:()=>h('button',{type:'button',class:'ddli-profile-remove flex items-center hover:font-bold',disabled:this.busy,onClick:async()=>{
       this.$refs.accountMenu?.hide();
       const generation=this.generation;
       try{await controls.messageBox.confirm('注销账号后，此账号及其云端数据将永久删除，也将失去多设备同步功能，并且不能被恢复。是否继续?','提示',{center:true,type:'warning',cancelButtonText:'取消',confirmButtonText:'确定'})}catch{return}
       if(generation!==this.generation)return;
       this.openEditor('delete')
      }},[h(controls.UserX,{size:18,class:'mr-2','aria-hidden':'true'}),'注销账号'])
     })
    ]),
    row('昵称',this.user.nickname||this.user.username,button('编辑',()=>this.openEditor('nickname'))),
    this.user.email?row('邮箱',this.user.email):null,
    row('密码','••••••',button('修改',()=>this.openEditor('password'))),
    this.editor?h(controls.Dialog,{modelValue:true,appendToBody:true,title,width:'min(360px, calc(100vw - 24px))',style:{'--el-dialog-title-font-size':'16px','--el-dialog-padding-primary':'36px'},beforeClose:done=>{if(!this.busy)done()},'onUpdate:modelValue':value=>{if(!value)this.closeEditor()}},{
     header:()=>h('h2',{class:'d-main text-xl font-bold'},title),
     default:()=>h(controls.Form,{size:'large',onSubmit:nick?this.saveNickname:deleting?this.deleteAccount:this.savePassword},()=>[
      nick?h(controls.FormItem,{error:this.error},()=>h(Input,{modelValue:this.nickname,'onUpdate:modelValue':value=>{this.nickname=value;this.error=''},disabled:this.busy,showWordLimit:true,maxlength:12,minlength:1,placeholder:'请输入昵称','aria-label':'昵称',autocomplete:'nickname',prefixIcon:controls.UserIcon})):null,
      !nick?h('p',{class:'f12 mb-2 d-sub'},deleting?'注销将永久删除账号及其云端数据，无法撤销。请输入当前密码确认。':'修改前会保存恢复点，成功后所有设备须重新登录。'):null,
      !nick?field('当前密码',deleting?'deletePassword':'currentPassword','current-password'):null,
      !nick&&!deleting?field('新密码','newPassword','new-password'):null,
      !nick&&!deleting?field('确认新密码','confirmPassword','new-password'):null,
      !nick&&this.error?h('p',{class:'ddli-profile-error',role:'alert'},this.error):null,
      h('div',{class:'ac mt-8 mb-4 flex'},[
       h(Button,{size:'large',class:'flex-1',disabled:this.busy,onClick:this.closeEditor},()=>'取 消'),
       h(Button,{size:'large',class:'flex-1',nativeType:'submit',type:deleting?'danger':'primary',loading:this.busy},()=>deleting?'确认注销':'确 定')
      ])
     ])
    }):null,
   ]):this.error?button('重试',this.load):h('p',{role:'status'},'正在读取个人信息…'),
   this.error&&!this.editor?h('p',{role:'alert',class:'ddli-profile-error'},this.error):null,
   this.message?h('p',{role:'status',class:'ddli-settings-card-desc ddli-profile-ok'},this.message):null,
  ]);
  },
 };
}
