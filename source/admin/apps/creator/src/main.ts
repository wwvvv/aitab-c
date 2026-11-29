import {platform, redirectToDesktopLogin} from './session';

async function start() {
  const session = await platform<{user?:{userId:string;username:string}}>('/auth/session').catch(error => {
    if (error.status === 401) return null;
    throw error;
  });
  if (!session?.user) { redirectToDesktopLogin(); return; }
  const [{initPreferences}, {logo}] = await Promise.all([import('@vben/preferences'), import('@aitab/ui')]);
  const namespace = 'aitab-creator';
  await initPreferences({namespace,overrides:{app:{name:'AiTab 创作者中心',defaultHomePath:'/home',enablePreferences:false,defaultAvatar:logo},logo:{source:logo,sourceDark:logo},copyright:{enable:false},widget:{notification:false,languageToggle:false,logoutButtonPosition:'none',lockScreen:false,globalSearch:false},shortcutKeys:{globalLockScreen:false}}});
  const {bootstrap} = await import('./bootstrap');
  await bootstrap(namespace, session.user);
}
start().catch(error => { document.getElementById('creator-app')!.textContent = error.message || '创作者中心加载失败'; });
