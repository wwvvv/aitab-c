import {createApp} from 'vue';
import {createRouter, createWebHistory} from 'vue-router';
import {setupI18n} from '@vben/locales';
import {initStores, useAccessStore, useUserStore} from '@vben/stores';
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
    {path:'apps/:appId/upload',name:'upload',meta:{title:'上传与更新'},component:async()=>{await import('./form');return import('./views/Upload.vue');}},
    {path:'apps/:appId/status',name:'status',meta:{title:'审核状态'},component:()=>import('./views/ReviewStatus.vue')},
    {path:'apps/:appId/releases/:releaseId',name:'release',meta:{title:'候选详情'},component:async()=>{await import('./form');return import('./views/Release.vue');}},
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
  await setupI18n(app,{defaultLocale:'zh-CN',loadMessages:async()=>({})});
  await initStores(app,{namespace});
  useUserStore().setUserInfo({userId:user.userId,username:user.username,realName:user.username,roles:[],avatar:'',homePath:'/home'});
  useAccessStore().setAccessMenus(pages.slice(0,2).map(p=>({name:p.meta.title,path:'/'+p.path})));
  app.use(router);await router.isReady();app.mount('#creator-app');
}
