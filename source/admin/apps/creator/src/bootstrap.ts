import {createApp, defineComponent, h} from 'vue';
import {createRouter, createWebHashHistory, RouterView} from 'vue-router';
import {registerAccessDirective} from '@vben/access';
import {BasicLayout} from '@vben/layouts';
import {setupI18n} from '@vben/locales';
import {initStores, useAccessStore, useUserStore} from '@vben/stores';
import {initTippy} from '@vben/common-ui/es/tippy';
import {registerLoadingDirective} from '@vben/common-ui/es/loading';
import {ConfigProvider} from 'ant-design-vue';
import {theme} from '@aitab/ui';
import '@vben/styles';
import '@vben/styles/antd';
import Workspace from './workspace';

export async function bootstrap(namespace:string, user:{userId:string;username:string}) {
  // Preview fragments contain the redemption secret. The dashboard router must never interpret one as a route.
  if (location.pathname.startsWith('/creator/preview/')) { createApp(Workspace).mount('#creator-app'); return; }
  const layout = defineComponent({setup:()=>()=>h(BasicLayout,{}, {'user-dropdown':()=>user.username})});
  const pages = [
    {path:'home',name:'我的应用'}, {path:'agreement',name:'创作者协议'},
    {path:'apps/:appId/upload',name:'上传版本'}, {path:'apps/:appId/status',name:'审核状态'},
    {path:'apps/:appId/releases/:releaseId',name:'候选详情'},
  ];
  const router = createRouter({history:createWebHashHistory('/creator/'),routes:[{path:'/',component:layout,redirect:'/home',children:pages.map(p=>({...p,meta:{title:p.name,keepAlive:false},component:Workspace}))}]});
  const app = createApp({setup:()=>()=>h(ConfigProvider,{theme:{token:theme}},{default:()=>h(RouterView)})});
  await setupI18n(app,{defaultLocale:'zh-CN',loadMessages:async()=>({})});
  await initStores(app,{namespace});
  useUserStore().setUserInfo({userId:user.userId,username:user.username,realName:user.username,roles:[],avatar:'',homePath:'/home'});
  useAccessStore().setAccessMenus(pages.slice(0,2).map(p=>({name:p.name,path:'/'+p.path})));
  registerAccessDirective(app);registerLoadingDirective(app,{loading:'loading'});initTippy(app);
  app.use(router);await router.isReady();app.mount('#creator-app');
}
