import {initPreferences} from '@vben/preferences';
import {overridesPreferences} from './preferences';
async function start(){
 const namespace='aitab-review-dashboard';
 await initPreferences({namespace,overrides:overridesPreferences});
 const {bootstrap}=await import('./bootstrap');await bootstrap(namespace);
}
start().catch(error=>{document.getElementById('app')!.textContent=error.message||'后台加载失败，请刷新页面';});
