import test from 'node:test';
import assert from 'node:assert/strict';
import {installWindowViewport} from '../src/browser/window-viewport.mjs';

test('viewport follows resize, rotation and visual viewport panning and removes listeners',()=>{
 const listeners=()=>{const map=new Map();return {addEventListener:(n,f)=>map.set(n,f),removeEventListener:(n,f)=>{if(map.get(n)===f)map.delete(n);},fire:n=>map.get(n)?.(),map};};
 const visual=Object.assign(listeners(),{offsetLeft:0,offsetTop:0,width:390,height:700});
 const win=Object.assign(listeners(),{visualViewport:visual,innerWidth:390,innerHeight:700});
 const values=new Map(),root={style:{setProperty:(k,v)=>values.set(k,v)}};
 const dispose=installWindowViewport(win,root);
 assert.equal(values.get('--ddli-viewport-height'),'700px');
 Object.assign(visual,{offsetTop:24,width:700,height:390});visual.fire('resize');
 assert.equal(values.get('--ddli-viewport-width'),'700px');
 assert.equal(values.get('--ddli-viewport-y'),'24px');
 visual.offsetTop=35;visual.fire('scroll');assert.equal(values.get('--ddli-viewport-y'),'35px');
 dispose();assert.equal(win.map.size,0);assert.equal(visual.map.size,0);
});
