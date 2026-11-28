// 子应用桌面图标与复用图标组件
// MIT License, Copyright 2026 Amit Pathak; see ../../vendor/dalios/LICENSE.
import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {getAppCenterApp} from '/ddli.cn/app-center-contract.mjs';
import {appCenterCatalogState,loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';

const hueFor = id => [...(id || '')].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 360, 0);

export const AppCenterAppIcon = {
  name: 'AppCenterAppIcon',
  props: { appId: String },
  data() {
    return { failed: false };
  },
  computed: {
    app() {
      return getAppCenterApp(this.appId,appCenterCatalogState.catalog);
    }
  },
  watch: {
    'app.icon_url'() { this.failed = false; },
    appId() {
      this.failed = false;
    }
  },
  render() {
    const app = this.app;
    const fallback = (app?.name || '?').trim().charAt(0).toUpperCase() || '?';
    const hue = hueFor(app?.id);
    const gradBg = `linear-gradient(135deg, hsl(${hue}, 70%, 52%), hsl(${(hue + 30) % 360}, 75%, 42%))`;

    return h('span', {
      class: 'ddli-app-center-app-icon',
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        borderRadius: 'inherit',
        background: gradBg,
        color: '#fff',
        fontWeight: '700',
        fontSize: '1.4em',
        flexShrink: '0'
      }
    }, [
      app?.icon_url && !this.failed
        ? h('img', {
            src: app.icon_url,
            alt: '',
            loading: 'lazy',
            onError: () => { this.failed = true; },
            style: {
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              pointerEvents: 'none'
            }
          })
        : fallback
    ]);
  }
};

export default {
  name: 'AppCenterDesktopAppCard',
  props: {
    data: { type: Object, default: () => ({}) },
    size: String
  },
  data() {
    return { failed: false };
  },
  mounted() { loadAppCenterCatalog().catch(()=>{}); },
  computed: {
    app() {
      return getAppCenterApp(this.data?.appId,appCenterCatalogState.catalog);
    }
  },
  watch: {
    'app.icon_url'() { this.failed = false; },
    'data.appId'() {
      this.failed = false;
    }
  },
  render() {
    const app = this.app;
    const hue = hueFor(app?.id||this.data?.appId);
    const gradBg = `linear-gradient(135deg, hsl(${hue}, 70%, 52%), hsl(${(hue + 30) % 360}, 75%, 42%))`;
    const fallback = (app?.name || this.data?.name || '?').trim().charAt(0).toUpperCase() || '?';
    const iconUrl=app?.icon_url||this.data?.src||'';

    // Desktop zip launchers retain their public-catalog icon without registering a component per app.
    if (iconUrl && !this.failed) {
      return h('img', {
        class: 'ddli-app-center-app-card app-item-img w-full h-full',
        'data-app-id': this.data?.appId || '',
        src: iconUrl,
        alt: app?.name || this.data?.name || '',
        loading: 'lazy',
        onError: () => { this.failed = true; },
        style: {
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          display: 'block',
          pointerEvents: 'none',
          backgroundColor: `hsl(${hue}, 60%, 45%)`
        }
      });
    }

    // 缺图或未知应用时：采用充满整个图标容器的渐变底色与首字母呈现，完全贴合圆角规范
    return h('div', {
      class: 'ddli-app-center-app-card app-item-img w-full h-full flex items-center justify-center',
      'data-app-id': this.data?.appId || '',
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: gradBg,
        color: '#fff',
        fontWeight: '700',
        fontSize: '22px',
        userSelect: 'none',
        pointerEvents: 'none'
      }
    }, [fallback]);
  }
};
