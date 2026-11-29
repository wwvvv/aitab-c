import {createRouter,createWebHashHistory} from 'vue-router';
import BasicLayout from '../layouts/basic.vue';
import {canReview,canPublish,hasRole} from '../session';
export const pages=[
 {path:'/home',name:'首页',component:()=>import('../views/Home.vue'),allowed:()=>true},
 {path:'/reviews',name:'待审核',component:()=>import('../views/Reviews.vue'),allowed:()=>canReview.value},
 {path:'/publications',name:'发布与回退',component:()=>import('../views/Publications.vue'),allowed:()=>canPublish.value},
 {path:'/roles',name:'角色管理',component:()=>import('../views/Administration.vue'),allowed:()=>hasRole('platform_admin')},
 {path:'/creators',name:'创作者封禁',component:()=>import('../views/Administration.vue'),allowed:()=>hasRole('platform_admin')},
];
export const router=createRouter({history:createWebHashHistory('/dashboard/'),routes:[{path:'/',component:BasicLayout,redirect:'/home',children:[...pages.map(p=>({path:p.path,name:p.name,component:p.component,meta:{title:p.name}})),{path:'releases/:releaseId',name:'审核详情',component:pages[1]!.component,meta:{title:'审核详情'}}]},{path:'/:pathMatch(.*)*',redirect:'/home'}]});
router.beforeEach(to=>{if(to.name==='审核详情'&&!canReview.value)return '/home';const page=pages.find(p=>p.name===to.name);return page&&!page.allowed()?'/home':true;});
