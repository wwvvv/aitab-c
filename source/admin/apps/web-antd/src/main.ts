import { initPreferences, preferences, updatePreferences } from '@vben/preferences';
import { unmountGlobalLoading } from '@vben/utils';

import { brandLogo, overridesPreferences, preferencesExtension } from './preferences';

/**
 * 应用初始化完成之后再进行页面加载渲染
 */
async function initApplication() {
  // name用于指定项目唯一标识
  // 用于区分不同项目的偏好设置以及存储数据的key前缀以及其他一些需要隔离的数据
  const env = import.meta.env.PROD ? 'prod' : 'dev';
  const appVersion = import.meta.env.VITE_APP_VERSION;
  const namespace = `${import.meta.env.VITE_APP_NAMESPACE}-${appVersion}-${env}`;

  // app偏好设置初始化
  await initPreferences({
    extension: preferencesExtension,
    namespace,
    overrides: overridesPreferences,
  });

  // Migrate only known old defaults; cached custom branding remains untouched.
  const oldLogo = 'https://unpkg.com/@vbenjs/static-source@0.1.7/source/logo-v1.webp';
  const oldAvatar = 'https://unpkg.com/@vbenjs/static-source@0.1.7/source/avatar-v1.webp';
  updatePreferences({
    app: preferences.app.defaultAvatar === oldAvatar ? { defaultAvatar: brandLogo } : {},
    logo: {
      ...(preferences.logo.source === oldLogo ? { source: brandLogo } : {}),
      ...(preferences.logo.sourceDark === oldLogo ? { sourceDark: brandLogo } : {}),
    },
  });

  // Business capabilities are fixed, even if older demo preferences were cached.
  updatePreferences({
    app: { enablePreferences: false, name: 'AiTab 管理' },
    copyright: { enable: false, icp: '' },
    widget: { notification: false, lockScreen: false, logoutButtonPosition: 'user-dropdown' },
    shortcutKeys: { globalLockScreen: false },
  });

  // 启动应用并挂载
  // vue应用主要逻辑及视图
  const { bootstrap } = await import('./bootstrap');
  await bootstrap(namespace);

  // 移除并销毁loading
  unmountGlobalLoading();
}

initApplication();

