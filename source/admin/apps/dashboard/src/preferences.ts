import {logo} from '@aitab/ui';
import {defineOverridesPreferences} from '@vben/preferences';
export const overridesPreferences=defineOverridesPreferences({app:{name:'AiTab 审核后台',defaultHomePath:'/home',enablePreferences:false,defaultAvatar:logo},logo:{source:logo,sourceDark:logo},copyright:{enable:false},widget:{notification:false,languageToggle:false,logoutButtonPosition:'none',lockScreen:false,globalSearch:false},shortcutKeys:{globalLockScreen:false}});
