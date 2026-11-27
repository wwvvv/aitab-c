import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import DesktopIcon from '/ddli.cn/desktop-icon.mjs';
export default {name:'DTabGalleryCard',props:{size:String,data:{type:Object,default:()=>({})}},render(){return h(DesktopIcon,{size:this.size,data:{...this.data,component:'gallery'}});}};
