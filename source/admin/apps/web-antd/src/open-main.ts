import { createApp } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import '@vben/styles';
import '@vben/styles/antd';
import 'ant-design-vue/dist/reset.css';
import OpenReview from './open-review.vue';

const router = createRouter({
  history: createWebHashHistory('/'),
  routes: [
    { path: '/', component: OpenReview },
    { path: '/releases/:releaseId', component: OpenReview },
  ],
});

createApp(OpenReview).use(router).mount('#app');
