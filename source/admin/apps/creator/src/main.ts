import { createApp, h, onMounted, onUnmounted, ref } from 'vue';
import { Alert, Button, Checkbox, ConfigProvider, Spin } from 'ant-design-vue';
import {createApiClient} from '../../../../webos/ddli-lite/src/browser/api-client.mjs';
import 'ant-design-vue/dist/reset.css';
import './style.css';

type Agreement = {
  content: string;
  version: string;
  sha256: string;
  signingOpen: boolean;
  signed: boolean;
  signedAt?: string | null;
};

const {platform} = createApiClient();

function AgreementApp() {
  const agreement = ref<Agreement | null>(null);
  const loading = ref(true);
  const saving = ref(false);
  const accepted = ref(false);
  const error = ref('');
  const notice = ref('');
  const view = ref(location.hash === '#/agreement' ? 'agreement' : 'home');
  const navigate = () => {view.value = location.hash === '#/agreement' ? 'agreement' : 'home';};
  let csrfToken = '';
  let displayed: Pick<Agreement, 'version' | 'sha256'> | null = null;

  async function load() {
    loading.value = true;
    error.value = '';
    try {
      const session = await platform('/auth/session');
      const result = await platform('/creator/agreement');
      csrfToken = session.csrfToken;
      accepted.value = false;
      agreement.value = result;
      displayed = { version: result.version, sha256: result.sha256 };
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '协议加载失败，请重试。';
    } finally {
      loading.value = false;
    }
  }

  async function sign() {
    if (!agreement.value?.signingOpen || agreement.value.signed || !accepted.value || !displayed || saving.value) return;
    saving.value = true;
    error.value = '';
    notice.value = '';
    try {
      await platform('/creator/agreement', {method:'POST',input:displayed,csrfToken});
      notice.value = '签署成功，已记录当前协议版本。';
      accepted.value = false;
      await load();
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '签署失败，请刷新协议后重试。';
    } finally {
      saving.value = false;
    }
  }

  onMounted(() => { window.addEventListener('hashchange',navigate); void load(); });
  onUnmounted(() => window.removeEventListener('hashchange',navigate));

  return () => h(ConfigProvider, { theme: { token: { colorPrimary: '#3157c8', borderRadius: 8, fontFamily: 'Inter, "Segoe UI", "Microsoft YaHei", sans-serif' } } }, () => h('main', { class: 'creator-shell' }, [
    h('header', { class: 'topbar' }, [h('a', { href: '/', class: 'brand', 'aria-label': '返回 AiTab 主站' }, [h('span', { class: 'brand-mark' }, 'A'), h('span', 'AiTab')]), h('a', { class: 'site-link', href: '/' }, '返回主站')]),
    h('section', { class: 'content' }, [
      h('h1', view.value === 'agreement' ? '创作者协议' : '创作者签约'),
      error.value ? h(Alert, { type: 'error', showIcon: true, message: error.value, class: 'notice' }) : null,
      notice.value ? h(Alert, { type: 'success', showIcon: true, message: notice.value, class: 'notice' }) : null,
      loading.value ? h('div', {class:'loading'}, [h(Spin), '正在读取协议…']) : agreement.value ? view.value === 'agreement' ? h('article', {class:'agreement-page'}, [
        h('p', agreement.value.version), h('pre',{class:'agreement-content'},agreement.value.content), h('a',{href:'#/'},'返回签约页'),
      ]) : h('div',{class:'signing-panel'},[
        h('div',{class:'version-line'},[h('span','当前版本'),h('strong',agreement.value.version)]),
        h('div',{class:'sign-controls'},[
          h('div',[h(Checkbox,{disabled:!agreement.value.signingOpen || agreement.value.signed,checked:accepted.value,'onUpdate:checked':(v:boolean)=>{accepted.value=v;}},()=> '我已阅读'), ' ',h('a',{href:'#/agreement'},agreement.value.signingOpen?'创作者协议':'协议草案')]),
          h(Button,{type:'primary',loading:saving.value,disabled:!agreement.value.signingOpen || agreement.value.signed || !accepted.value,onClick:sign},()=>agreement.value?.signed?'已签署':agreement.value?.signingOpen?'确认签署':'暂不开放签署'),
        ]),
      ]) : null,
    ]),
    h('footer', 'AiTab 创作者中心'),
  ]));
}

createApp({setup:AgreementApp}).mount('#creator-app');
