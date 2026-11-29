import {createApp} from 'vue';
import {createRouter, createWebHistory} from 'vue-router';
import {registerAccessDirective} from '@vben/access';
import {globalShareState} from '@vben/common-ui';
import {setupI18n} from '@vben/locales';
import {initStores, useAccessStore, useUserStore} from '@vben/stores';
import {initTippy} from '@vben/common-ui/es/tippy';
import {registerLoadingDirective} from '@vben/common-ui/es/loading';
import {Input, Select, Checkbox, Button} from 'ant-design-vue';
import {initSetupVbenForm} from '../../dashboard/src/adapter/form';
import '@vben/styles';
import '@vben/styles/antd';
import App from './App.vue';
import CreatorLayout from './CreatorLayout.vue';
import {collectPreviewSecret} from './preview-secret';

export async function bootstrap(namespace:string, user:{userId:string;username:string}) {
  collectPreviewSecret();
  const pages = [
    {path:'home',name:'home',meta:{title:'我的应用'},component:()=>import('./views/Apps.vue')},
    {path:'agreement',name:'agreement',meta:{title:'创作者协议'},component:()=>import('./views/Agreement.vue')},
    {path:'apps/:appId/upload',name:'upload',meta:{title:'上传与更新'},component:()=>import('./views/Upload.vue')},
    {path:'apps/:appId/status',name:'status',meta:{title:'审核状态'},component:()=>import('./views/ReviewStatus.vue')},
    {path:'apps/:appId/releases/:releaseId',name:'release',meta:{title:'候选详情'},component:()=>import('./views/Release.vue')},
    {path:'preview/:id',name:'preview',meta:{title:'运行预览',hideInTab:true},component:()=>import('./views/Preview.vue')},
  ];
  const router = createRouter({
    history: createWebHistory('/creator/'),
    routes: [{path:'/',component:CreatorLayout,children:[
      {path:'',redirect:to=>({path:to.hash.startsWith('#/') && !to.hash.startsWith('#//') ? to.hash.slice(1) : '/home',hash:''})},
      ...pages,
    ]}],
  });
  const app = createApp(App);
  globalShareState.setComponents({Input, Textarea:Input.TextArea, Select, Checkbox, Button, PrimaryButton:Button});
  await initSetupVbenForm();
  await setupI18n(app,{defaultLocale:'zh-CN',loadMessages:async()=>({})});
  await initStores(app,{namespace});
  useUserStore().setUserInfo({userId:user.userId,username:user.username,realName:user.username,roles:[],avatar:'',homePath:'/home'});
  useAccessStore().setAccessMenus(pages.slice(0,2).map(p=>({name:p.meta.title,path:'/'+p.path})));
  registerAccessDirective(app);registerLoadingDirective(app,{loading:'loading'});initTippy(app);
  app.use(router);await router.isReady();app.mount('#creator-app');
}
