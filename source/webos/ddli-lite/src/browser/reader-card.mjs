import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {Y as Progress} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {lightReadSummary,LIGHTREAD_TARGET_KEY,formatRelativeReadTime} from '/ddli.cn/lightread-host.mjs';
import DesktopIcon from '/ddli.cn/desktop-icon.mjs';
export default {name:'DTabReaderCard',props:{size:String,data:{type:Object,default:()=>({})}},data(){return {book:null};},
 mounted(){this.alive=true;this.sequence=0;this.refresh=async event=>{if(event?.type==='storage'&&!/^(ddli-lightread-summary|ddli-lightread-scope|token|userInfo)/.test(event.key||''))return;const sequence=++this.sequence;try{const book=await lightReadSummary();if(this.alive&&sequence===this.sequence)this.book=book;}catch{if(this.alive&&sequence===this.sequence)this.book=null;}};this.refresh();for(const event of ['ddli-lightread-updated','focus','storage'])window.addEventListener(event,this.refresh);},
 beforeUnmount(){this.alive=false;for(const event of ['ddli-lightread-updated','focus','storage'])window.removeEventListener(event,this.refresh);},
 methods:{
   selectTarget(target){
     try{if(target)sessionStorage.setItem(LIGHTREAD_TARGET_KEY,target);else sessionStorage.removeItem(LIGHTREAD_TARGET_KEY);}catch{}
   }
 },
 render(){
   const s = this.size || '2x2';
   const p = Math.round(Math.max(0, Math.min(1, this.book?.progress || 0)) * 100);
   const title = this.book?.title || '我的书架';
   const author = this.book?.author || '';
   const format = (this.book?.format || '').toUpperCase();
   const count = this.book?.count ?? 0;
   const relTime = formatRelativeReadTime(this.book?.lastReadAt);
   const recent = Array.isArray(this.book?.recentBooks) && this.book.recentBooks.length
     ? this.book.recentBooks
     : (this.book?.title ? [{ id: this.book.id, title: this.book.title, progress: this.book.progress || 0, format: this.book.format }] : []);

   // 1x1: 默认用图标
   if (s === '1x1' || s === 'mini') {
     return h(DesktopIcon,{size:s,data:{...this.data,component:'reader'}});
   }

   // 1x2: 紧凑横条（标题 + 进度，不含图标/封面）
   if (s === '1x2') {
     return h('div', {
       class: 'ddli-reader-card ddli-reader-1x2 h-full w-full flex flex-col justify-between p-2.5 d-bg-panel d-label text-left overflow-hidden select-none cursor-pointer'
     }, [
       h('strong', { class: 'f13 font-bold d-elip' }, title),
       h('div', { class: 'flex items-center gap-2 w-full' }, [
         h(Progress, { percentage: p, showText: false, strokeWidth: 4, class: 'flex-1' }),
         h('span', { class: 'f11 d-label-2 font-mono shrink-0' }, p + '%')
       ])
     ]);
   }

   // 2x1: 垂直窄条（标题 + 进度，不含图标/封面）
   if (s === '2x1') {
     return h('div', {
       class: 'ddli-reader-card ddli-reader-2x1 h-full w-full flex flex-col justify-between p-2.5 d-bg-panel d-label text-left overflow-hidden select-none cursor-pointer'
     }, [
      h('span', { class: 'f11 d-label-2' }, '阅读'),
       h('strong', { class: 'f13 font-bold my-auto line-clamp-3 leading-snug' }, title),
       h('div', { class: 'w-full' }, [
         h('div', { class: 'flex items-center justify-between mb-1' }, [
           h('span', { class: 'f11 font-mono font-bold d-label-2' }, p + '%')
         ]),
         h(Progress, { percentage: p, showText: false, strokeWidth: 4 })
       ])
     ]);
   }

   // 2x4: 宽屏看板（左栏当前在读，右栏最近书架列表直达）
   if (s === '2x4') {
     return h('div', {
       class: 'ddli-reader-card ddli-reader-2x4 h-full w-full flex items-stretch p-3.5 d-bg-panel d-label text-left overflow-hidden select-none cursor-pointer gap-4',
       onClick: () => this.selectTarget(this.book?.id || '')
     }, [
       h('div', { class: 'w-[42%] flex flex-col justify-between pr-3 border-r border-black/10 dark:border-white/10' }, [
         h('div', { class: 'flex items-center justify-between gap-1' }, [
           h('div', { class: 'flex items-center gap-1.5 min-w-0' }, [
             h('img', { src: '/ddli.cn/app-icons/reader.webp', class: 'w-5 h-5 rounded shrink-0 pointer-events-none' }),
             h('span', { class: 'f12 font-medium d-label-2 d-elip' }, '正在阅读')
           ]),
          format ? h('span', { class: 'f10 font-mono px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 d-label-2 shrink-0' }, format) : null
         ]),
         h('div', { class: 'my-1' }, [
           h('strong', { class: 'f15 font-bold d-elip2 leading-snug' }, title),
          h('p', { class: 'f11 d-label-2 mt-1 d-elip' }, author || (this.book?.title ? (relTime ? `${relTime}读过` : '点击继续阅读') : '导入 EPUB / TXT'))
         ]),
         h('div', { class: 'w-full' }, [
           h('div', { class: 'flex justify-between items-center mb-1' }, [
            h('span', { class: 'f11 d-label-2' }, relTime || '阅读进度'),
             h('span', { class: 'f11 font-mono font-bold d-label-2' }, p + '%')
           ]),
           h(Progress, { percentage: p, showText: false, strokeWidth: 4 })
         ])
       ]),
       h('div', { class: 'flex-1 min-w-0 flex flex-col justify-between py-0.5' }, [
         h('div', { class: 'flex items-center justify-between' }, [
           h('span', { class: 'f12 font-bold d-label-2' }, '书架在读'),
          h('span', { class: 'f11 d-label-2' }, count > 0 ? `共 ${count} 本` : '暂无藏书')
         ]),
         h('div', { class: 'flex-1 flex flex-col justify-center gap-1.5 my-1 overflow-hidden' },
           recent.length ? recent.slice(0, 2).map(item => {
             const itemPct = Math.round(Math.max(0, Math.min(1, item.progress || 0)) * 100);
             return h('div', {
               key: item.id || item.title,
               class: 'px-2.5 py-1.5 rounded bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 transition-colors flex items-center justify-between gap-2',
               onClick: e => { e.stopPropagation(); this.selectTarget(item.id || ''); e.currentTarget.closest('.ddli-reader-card')?.click(); }
             }, [
               h('span', { class: 'f12 d-elip flex-1 font-medium' }, item.title),
              h('span', { class: 'f11 font-mono d-label-2 shrink-0' }, itemPct + '%')
             ]);
           }) : [
             h('div', { class: 'p-2 rounded bg-black/5 dark:bg-white/5 text-center' }, [
              h('span', { class: 'f12 d-label-2' }, '点击导入电子书开始阅读')
             ])
           ]
         ),
         h('div', {
           class: 'flex items-center justify-between pt-0.5',
           onClick: e => { e.stopPropagation(); this.selectTarget('__library__'); e.currentTarget.closest('.ddli-reader-card')?.click(); }
         }, [
          h('span', { class: 'f11 d-label-2' }, this.book?.scope === 'guest' ? '本机书架' : '云端同步书架'),
           h('span', { class: 'f11 d-label-2 font-medium hover:underline' }, '全部书架 →')
         ])
       ])
     ]);
   }

   // 2x2: 标准中方卡 (默认)
   const scopeText = this.book?.scope === 'guest' ? '本机' : (this.book?.scope ? '账号' : '');
   const subMeta = [author, count > 0 ? `共 ${count} 本` : ''].filter(Boolean).join(' · ');
   return h('div', {
     class: 'ddli-reader-card ddli-reader-2x2 h-full w-full flex flex-col justify-between p-3 d-bg-panel d-label text-left overflow-hidden select-none cursor-pointer'
   }, [
     h('div', { class: 'flex items-center justify-between w-full gap-1' }, [
       h('span', { class: 'f12 d-label-2 font-medium' }, '阅读'),
       h('div', { class: 'flex items-center gap-1' }, [
        format ? h('span', { class: 'f10 font-mono px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 d-label-2' }, format) : null,
        scopeText ? h('span', { class: 'f11 d-label-2 px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/5' }, scopeText) : null
       ])
     ]),
     h('div', { class: 'my-auto py-1' }, [
       h('strong', { class: 'f16 font-bold d-elip2 leading-snug' }, title),
      subMeta ? h('p', { class: 'f12 d-label-2 mt-1 d-elip' }, subMeta) : null
     ]),
     h('div', { class: 'w-full mt-1' }, [
       h('div', { class: 'flex items-center justify-between mb-1' }, [
        h('span', { class: 'f11 d-label-2' }, relTime || '阅读进度'),
         h('span', { class: 'f11 font-mono font-bold d-label-2' }, p + '%')
       ]),
       h(Progress, { percentage: p, showText: false, strokeWidth: 5 })
     ])
   ]);
 }
};
