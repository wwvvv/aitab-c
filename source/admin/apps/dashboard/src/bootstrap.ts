import {createApp} from 'vue';
import {registerAccessDirective} from '@vben/access';
import {initStores,useAccessStore,useUserStore} from '@vben/stores';
import {initTippy} from '@vben/common-ui/es/tippy';
import {registerLoadingDirective} from '@vben/common-ui/es/loading';
import '@vben/styles';
import '@vben/styles/antd';
import './views/review.css';
import App from './app.vue';
import {setupI18n} from './locales';
import {router,pages} from './router';
import {session,api,hasRole,type Session} from './session';
import {initComponentAdapter} from './adapter/component';
import {initSetupVbenForm} from '@aitab/ui/form';
export async function bootstrap(namespace:string){
 const app=createApp(App);
 await initComponentAdapter();await initSetupVbenForm();await setupI18n(app);await initStores(app,{namespace});
 session.value=await api<Session>('/session');const actor=session.value.actor;
 if(!hasRole('platform_admin','app_reviewer','operations'))throw Error('当前身份没有审核或发布权限');
 useUserStore().setUserInfo({userId:actor.id,username:actor.username,realName:actor.username,roles:actor.roles,avatar:'',homePath:'/home'});
 useAccessStore().setAccessMenus(pages.filter(p=>p.allowed()).map(p=>({name:p.name,path:p.path})));
 registerAccessDirective(app);registerLoadingDirective(app,{loading:'loading'});initTippy(app);app.use(router);await router.isReady();app.mount('#app');
}
