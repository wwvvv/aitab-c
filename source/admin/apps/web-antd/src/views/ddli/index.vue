<script setup lang="ts">
import {computed,ref,reactive,watch} from 'vue';
import {useRoute} from 'vue-router';
import {Page} from '@vben/common-ui';
import {Button,Input,InputPassword,Select,Switch,Table,Tag,Modal,Alert,message} from 'ant-design-vue';
import {ddli} from '#/api/ddli';
import {filterUsers} from './user-filter';
import DesktopPreview from './DesktopPreview.vue';
import {parseDesktopPreview,type PreviewDesktop,type PreviewIssue} from './desktop-preview';
const route=useRoute(),rows=ref<any[]>([]),settings=ref<any>({}),busy=ref(false),error=ref(''),modalError=ref(''),editor=ref(''),dialog=ref(false),resetId=ref('');
const form=reactive({username:'',password:''});
const userQuery=ref(''),userStatus=ref('all'),userPage=ref(1);
const filteredUsers=computed(()=>filterUsers(rows.value,userQuery.value,userStatus.value));
watch([userQuery,userStatus],()=>{userPage.value=1;});
watch(()=>filteredUsers.value.length,count=>{userPage.value=Math.min(userPage.value,Math.max(1,Math.ceil(count/20)));});
const preview=ref<PreviewDesktop>(),previewText=ref<string|null>(null),previewIssue=ref<PreviewIssue>(),editorContainer=ref<HTMLElement|null>(null);
const previewStale=computed(()=>previewText.value!==null&&previewText.value!==editor.value);
async function updatePreview(){
 const text=editor.value,result=parseDesktopPreview(text);previewIssue.value=result.issue;if(result.issue)return;
 if(result.desktop===null){
  await run(async()=>{const bundled=await ddli('/ddli.cn/bundled-default-desktop.json');const parsed=parseDesktopPreview(JSON.stringify(bundled));if(parsed.issue)throw Error('内置桌面无法预览：'+parsed.issue.message);preview.value=parsed.desktop;previewText.value=text;});
 }else{preview.value=result.desktop;previewText.value=text;}
}
function locatePreviewIssue(){const input=editorContainer.value?.querySelector('textarea');if(!input)return;input.focus();if(previewIssue.value?.offset!==undefined){const offset=previewIssue.value.offset;input.setSelectionRange(offset,offset);}}
const title=computed(()=>String(route.meta.title));
const columns=[{title:'用户名',dataIndex:'username',width:180},{title:'昵称',dataIndex:'nickname',width:180},{title:'状态',key:'status',width:110},{title:'操作',key:'actions',width:290}];
async function run(fn:()=>Promise<void>,targetError=error){busy.value=true;targetError.value='';try{await fn();}catch(e){targetError.value=e instanceof Error?e.message:'操作失败';}finally{busy.value=false;}}
async function load(){await run(async()=>{if(route.path==='/users')rows.value=await ddli('/dtab/admin/users');else{settings.value=await ddli('/dtab/admin/settings');editor.value=JSON.stringify(settings.value.default_desktop,null,2);}});}
watch(()=>route.path,load,{immediate:true});
function open(id=''){resetId.value=id;modalError.value='';form.username='';form.password='';dialog.value=true;}
async function submit(){await run(async()=>{if(!resetId.value&&!form.username.trim())throw Error('请填写用户名');if(form.password.length<8)throw Error('密码至少 8 个字符');if(resetId.value)await ddli('/dtab/admin/users/'+resetId.value+'/password','PUT',{password:form.password});else await ddli('/dtab/admin/users','POST',form);dialog.value=false;form.password='';rows.value=await ddli('/dtab/admin/users');message.success('已保存');},modalError);}
async function disable(row:any){await run(async()=>{await ddli('/dtab/admin/users/'+row.id+'/disabled','PUT',{disabled:!row.disabled});rows.value=await ddli('/dtab/admin/users');});}
const deleting=ref<{id:string;username:string}|null>(null);
function remove(id:string,username:string){modalError.value='';deleting.value={id,username};}
async function confirmRemove(){
 if(busy.value||!deleting.value)return;
 const row=deleting.value;busy.value=true;error.value='';
 try{await ddli('/dtab/admin/users/'+encodeURIComponent(row.id),'DELETE');rows.value=await ddli('/dtab/admin/users');deleting.value=null;message.success('用户已删除');}
 catch(e){modalError.value=e instanceof Error?e.message:'删除失败';message.error(modalError.value);}
 finally{busy.value=false;}
}
function siteBasics(){
 const value=settings.value.site_basics;
 if(!value?.name?.trim())throw Error('请填写网站名称');
 for(const [key,label]of [['icon','网站图标'],['helpUrl','帮助链接'],['contactUrl','联系链接']] as const){
  if(!value[key]?.trim())continue;
  let url;try{url=new URL(value[key].trim());}catch{throw Error(label+'请填写完整的 http 或 https 地址');}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error(label+'请填写不含账号密码的 http 或 https 地址');
 }
 return value;
}
async function save(){await run(async()=>{const payload:any={expectedRevision:Number(settings.value.revision)};if(route.path==='/settings'){payload.registrationOpen=settings.value.registration_open;payload.siteBasics=siteBasics();}else payload.defaultDesktop=JSON.parse(editor.value);await ddli('/dtab/admin/settings','PUT',payload);settings.value=await ddli('/dtab/admin/settings');message.success('已保存');});}
async function useMine(){await run(async()=>{const data=await ddli('/dtab/desktop');editor.value=JSON.stringify(data.desktop,null,2);});}
</script>
<template>
 <Page :title="title" description="仅管理当前 AiTab 网站的数据">
  <Alert v-if="error" :message="error" type="error" show-icon class="mb-4" />
  <div class="bg-card rounded-lg p-6">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
   <div class="flex flex-wrap items-center gap-2">
    <Button :loading="busy" @click="load">刷新</Button>
    <Button v-if="route.path==='/users'" type="primary" :disabled="busy" @click="open()">添加用户</Button>
   </div>
   <span v-if="route.path==='/users'" class="text-xs text-muted-foreground">当前筛选 {{filteredUsers.length}} / {{rows.length}} 个账号（最多加载 500 个）</span>
  </div>
  <div v-if="route.path==='/users'" class="mb-4 flex flex-wrap items-center gap-3">
   <Input v-model:value="userQuery" aria-label="用户关键词" placeholder="用户名或昵称" class="!w-64" allow-clear />
   <Select v-model:value="userStatus" aria-label="用户状态筛选" :options="[{label:'全部状态',value:'all'},{label:'正常',value:'normal'},{label:'已停用',value:'disabled'}]" class="w-32" />
   <Button :disabled="busy" @click="userQuery='';userStatus='all'">重置筛选</Button>
  </div>
  <Table v-if="route.path==='/users'" size="middle" :data-source="filteredUsers" :columns="columns" row-key="id" :loading="busy" :scroll="{x:760}" :pagination="{current:userPage,pageSize:20,showSizeChanger:false,onChange:(value:number)=>userPage=value}">
   <template #bodyCell="{column,record}">
    <Tag v-if="column.key==='status'" :color="record.administrator?'processing':record.disabled?'error':'success'">{{record.administrator?'管理员':record.disabled?'已停用':'正常'}}</Tag>
    <template v-else-if="column.key==='actions'">
     <div class="flex flex-wrap items-center gap-2">
      <template v-if="!record.administrator">
       <Button size="small" :disabled="busy" @click="open(record.id)">重置密码</Button>
       <Button size="small" :disabled="busy" :danger="!record.disabled" @click="disable(record)">{{record.disabled?'恢复账号':'停用账号'}}</Button>
       <Button size="small" danger :disabled="busy" @click="remove(record.id,record.username)">删除</Button>
      </template>
      <span v-else class="text-xs text-muted-foreground">管理员账号受保护</span>
     </div>
    </template>
   </template>
  </Table>
  <template v-else-if="route.path==='/settings'">
   <div v-if="settings.site_basics" class="max-w-2xl space-y-6">
    <section class="space-y-4 rounded-lg border p-4">
     <h2 class="text-base font-semibold">基础品牌信息</h2>
     <div><label for="site-name" class="mb-1.5 block text-sm font-medium">网站名称</label><Input id="site-name" v-model:value="settings.site_basics.name" :maxlength="80" :disabled="busy" placeholder="例如：AiTab" /><p class="mt-1.5 text-xs text-muted-foreground">显示在前台浏览器标签上，不改个人桌面名称。</p></div>
     <div><label for="site-icon" class="mb-1.5 block text-sm font-medium">网站图标地址</label><Input id="site-icon" v-model:value="settings.site_basics.icon" :maxlength="2000" :disabled="busy" placeholder="完整的 http 或 https 图片地址，可留空" /><p class="mt-1.5 text-xs text-muted-foreground">用于浏览器标签图标；留空使用原版图标。本期不做图片上传。</p></div>
     <div><label for="site-description" class="mb-1.5 block text-sm font-medium">网站简介</label><Input id="site-description" v-model:value="settings.site_basics.description" :maxlength="500" :disabled="busy" placeholder="简短说明网站用途，可留空" /><p class="mt-1.5 text-xs text-muted-foreground">写入页面说明，不在首页增加介绍块。</p></div>
    </section>
    <section class="space-y-4 rounded-lg border p-4">
     <h2 class="text-base font-semibold">帮助与反馈链接</h2>
     <div><label for="site-help" class="mb-1.5 block text-sm font-medium">帮助链接</label><Input id="site-help" v-model:value="settings.site_basics.helpUrl" :maxlength="2000" :disabled="busy" placeholder="完整的 http 或 https 地址，可留空" /><p class="mt-1.5 text-xs text-muted-foreground">原版“设置 → 关于 → 使用帮助”打开此地址。</p></div>
     <div><label for="site-contact" class="mb-1.5 block text-sm font-medium">联系链接</label><Input id="site-contact" v-model:value="settings.site_basics.contactUrl" :maxlength="2000" :disabled="busy" placeholder="完整的 http 或 https 地址，可留空" /><p class="mt-1.5 text-xs text-muted-foreground">“联系我们”和“产品反馈／意见反馈”打开此地址。链接留空时说明尚未设置。</p></div>
    </section>
    <section class="space-y-3 rounded-lg border p-4">
     <div class="flex items-center justify-between gap-4">
      <div><h2 class="text-sm font-semibold">允许自行注册</h2><p class="mt-1 text-xs text-muted-foreground">关闭后，只有管理员能添加新用户。已有账号不受影响。</p></div>
      <Switch v-model:checked="settings.registration_open" :disabled="busy" aria-label="允许自行注册" />
     </div>
    </section>
    <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
     <p class="m-0 text-xs text-muted-foreground">保存后刷新前台页面生效，不会覆盖已有用户的桌面、便签或待办。</p>
     <Button type="primary" :loading="busy" @click="save">保存设置</Button>
    </div>
   </div>
  </template>
  <template v-else>
   <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
    <p class="m-0 text-sm text-muted-foreground">只影响以后创建的新账号，不会覆盖已有用户的桌面。可先在用户页面编辑自己的桌面，再读取到这里。</p>
    <Button :disabled="busy" @click="useMine">读取我的桌面</Button>
   </div>
   <div class="space-y-4">
    <div ref="editorContainer"><Input.TextArea v-model:value="editor" :rows="18" class="font-mono text-xs" aria-label="默认桌面 JSON" /></div>
    <div class="flex flex-wrap items-center gap-2">
     <Button :disabled="busy" @click="updatePreview">预览当前草稿</Button>
     <span v-if="previewStale" class="text-sm text-muted-foreground">草稿已更改，下面的预览已过期，请重新预览。</span>
     <span v-else-if="previewText===null" class="text-sm text-muted-foreground">点击预览以查看当前草稿。</span>
     <span v-else-if="previewText.trim()==='null'" class="text-sm text-muted-foreground">当前草稿为 null，新账号使用下方内置默认桌面。</span>
    </div>
    <Alert v-if="previewIssue" type="error" show-icon :message="previewIssue.message">
     <template #description><Button size="small" @click="locatePreviewIssue">定位到 JSON 编辑框</Button><span class="ml-2">修复后重新预览；草稿不会丢失。</span></template>
    </Alert>
    <DesktopPreview v-if="previewText!==null" :desktop="preview ?? null" />
    <div class="flex flex-wrap justify-end gap-2"><Button type="primary" :loading="busy" @click="save">保存默认桌面</Button></div>
   </div>
  </template>
 </div>
 <Modal v-model:open="dialog" :title="resetId?'重置用户密码':'添加用户'" :confirm-loading="busy" :mask-closable="false" @ok="submit" @cancel="!busy&&(modalError='')">
  <Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-4" />
  <div class="space-y-3">
   <div v-if="!resetId"><label for="user-add-name" class="mb-1 block text-sm font-medium">用户名</label><Input id="user-add-name" v-model:value="form.username" placeholder="3 至 24 位字母、数字、下划线" /></div>
   <div><label for="user-add-pass" class="mb-1 block text-sm font-medium">新密码</label><InputPassword id="user-add-pass" v-model:value="form.password" autocomplete="new-password" placeholder="至少 8 位的新密码" /></div>
   <p class="m-0 text-xs text-muted-foreground">{{resetId?'重置密码会让该用户已有登录会话失效。':'创建后用户可使用该用户名与密码登录。'}}</p>
  </div>
 </Modal>
 <Modal :open="!!deleting" :title="'删除用户 '+(deleting?.username||'')+'？'" ok-text="删除" cancel-text="取消" :ok-button-props="{danger:true}" :confirm-loading="busy" :cancel-button-props="{disabled:busy}" :closable="!busy" :keyboard="!busy" :mask-closable="false" @ok="confirmRemove" @cancel="!busy&&(deleting=null,modalError='')">
  <Alert v-if="modalError" :message="modalError" type="error" show-icon class="mb-3" />
  <p class="m-0">将永久删除该账号及其桌面、笔记、书架、会话等数据，此操作不可撤销。</p>
 </Modal>
 </Page>
</template>
