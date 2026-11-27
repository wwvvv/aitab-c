import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {e as Button,a as Input,c as Select,d as Option,k as Scrollbar,K as Slider,Z as Empty} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {readerModel,createReaderController} from '/ddli.cn/apps/reader/reader-page.mjs';
// Same Vue runtime, Element controls and d-layout/theme classes as native Notes.
export default {name:'DTabReaderContent',inheritAttrs:false,
 data(){return {model:readerModel(),search:'',shelfOpen:true};},
 mounted(){this.controller=createReaderController({model:this.model,surface:()=>this.$refs.surface,nextTick:()=>this.$nextTick()});this.controller.init();},
 beforeUnmount(){this.controller?.destroy();},
 methods:{
  run(operation){Promise.resolve().then(operation).catch(error=>{this.controller.reportError(error);});},
  flush(){return this.controller?.flush();},
  openBook(item){this.run(()=>this.controller.open(item));if(window.innerWidth<760)this.shelfOpen=false;}
 },
 render(){
  const m=this.model,disabled=m.loading||m.blocked||!m.ready,run=fn=>()=>this.run(fn);
  const button=(label,props={})=>h(Button,{size:'small',...props},{default:()=>label});
  const books=m.books.filter(x=>(x.title+' '+x.author).toLowerCase().includes(this.search.toLowerCase()));
  const list=books.map(item=>h('li',{key:item.id,class:'ddli-reader-book'+(m.active?.id===item.id?' is-active':'')},[
   button(item.title,{class:'book-open w-full',text:true,type:m.active?.id===item.id?'primary':'default',title:item.title,'aria-label':'阅读 '+item.title,disabled,onClick:()=>this.openBook(item)}),
   h('div',{class:'flex items-center justify-between px-1 ddli-reader-meta'},[h('span',{class:'f12 d-label-2 d-elip'},`${item.format.toUpperCase()} · ${Math.round((item.progress?.percentage||0)*100)}%`),button('移除',{class:'book-remove',text:true,disabled,onClick:run(()=>this.controller.remove(item))})])
  ]));
  return h('div',{...this.$attrs,class:['ddli-reader d-layout h-full d-label d-bg-inset',this.$attrs.class],onKeydown:event=>this.controller?.onKey(event)},[
   h('aside',{class:'d-layout-aside ddli-reader-aside p-3 d-bg-panel flex flex-col'+(this.shelfOpen?'':' is-collapsed')},[
    h('div',{class:'flex items-center justify-between gap-2'},[h('h2',{class:'f18 m-0'},'阅读'),h('span',{class:'f12 d-label-3 ddli-reader-meta'},`${m.books.length} / 50 本`)]),
    h('p',{class:'f12 d-label-2 m-0','data-reader-scope':m.guest?'guest':'account'},m.guest?'本机书架 · 无需登录':'账号书架'),
    h(Input,{size:'small',placeholder:'搜索书籍',modelValue:this.search,'onUpdate:modelValue':value=>{this.search=value;},clearable:true}),
    h('div',{class:'py-1'},[button('导入书籍',{id:'import-button',type:'primary',class:'w-full',disabled,onClick:()=>this.$refs.fileInput.click()}),h('input',{id:'book-file',ref:'fileInput',type:'file',accept:'.epub,.txt',class:'hidden',onChange:event=>{const file=event.target.files?.[0];event.target.value='';if(file)this.run(()=>this.controller.upload(file));}})]),
    h(Scrollbar,{class:'flex-1 min-h-0'},{default:()=>books.length?h('ul',{class:'reader-books'},list):h('p',{class:'f12 d-label-3 py-4 text-center'},this.search?'未找到匹配书籍':'书架空空如也')}),
    h('p',{class:'f12 d-label-3 m-0'},(m.guest?'仅存当前浏览器；清除站点数据会删除。':'书籍与进度保存在当前账号。')+' 单本上限 15 MiB。')
   ]),
   h('section',{class:'d-layout-content flex flex-col h-full min-w-0 p-3'},[
    h('header',{class:'ddli-reader-head flex items-center gap-2 py-2 shrink-0'},[
     button(this.shelfOpen?'收起书架':'展开书架',{class:'ddli-reader-shelf-toggle','aria-expanded':this.shelfOpen,onClick:()=>{this.shelfOpen=!this.shelfOpen;}}),
     button('书架',{id:'shelf-button',disabled,onClick:run(()=>this.controller.shelf())}),
     h('strong',{id:'book-title',class:'flex-1 min-w-0 d-elip f16'},m.active?.title||'我的书架'),
     m.active?button('A-',{'aria-label':'减小字号',disabled,onClick:()=>this.controller.font(-1)}):null,
     m.active?h('span',{id:'font-size',class:'f12 ddli-reader-meta'},String(m.progress.fontSize)):null,
     m.active?button('A+',{'aria-label':'增大字号',disabled,onClick:()=>this.controller.font(1)}):null,
     h('span',{class:'f12 d-label-3'},'跟随系统主题')
    ]),
    m.error?h('p',{id:'notice',role:'alert',class:'d-label-2 p-2'},m.error):null,
    h('div',{class:'relative flex-1 min-h-0 d-bg-panel'},[
     h('div',{ref:'surface',id:'reader-surface',class:'h-full w-full overflow-auto d-label',hidden:!m.active,onScroll:()=>this.controller?.onScroll()}),
     !m.active?h('div',{class:'ddli-reader-empty'},[
      h(Empty,{description:m.blocked?'请关闭后重新打开阅读器':m.books.length?'从书架选择一本书继续阅读':'导入 EPUB / TXT 即可开始阅读',imageSize:80}),
      !m.blocked&&!m.books.length?button('导入 EPUB / TXT',{type:'primary',disabled,onClick:()=>this.$refs.fileInput.click()}):null
     ]):null
    ]),
    m.active?h('footer',{class:'ddli-reader-foot flex items-center gap-2 py-2 shrink-0'},[
     h(Select,{id:'chapter-select',class:'ddli-reader-chapter',size:'small',modelValue:String(m.chapterIndex),disabled,'aria-label':'章节目录','onUpdate:modelValue':value=>this.run(()=>this.controller.chooseChapter(value))},{default:()=>m.chapters.map((chapter,index)=>h(Option,{key:index,label:chapter.label,value:String(index)}))}),
     h('div',{class:'ddli-reader-progress-wrap'},[
      button(m.active.format==='epub'?'上一页':'上一章',{id:'previous',disabled,onClick:run(()=>this.controller.turn(-1))}),
      h(Slider,{class:'flex-1',min:0,max:100,step:1,showTooltip:false,disabled,modelValue:Math.round(m.progress.percentage*100),'aria-label':'阅读进度',onChange:value=>this.run(()=>this.controller.seek(value))}),
      h('span',{id:'progress-label',class:'f12 ddli-reader-meta'},Math.round(m.progress.percentage*100)+'%'),
      button(m.active.format==='epub'?'下一页':'下一章',{id:'next',disabled,onClick:run(()=>this.controller.turn(1))})
     ])
    ]):null,
    h('p',{id:'status',role:'status',class:'f12 d-label-2 py-1 m-0'},m.status)
   ])
  ]);
 }
};
