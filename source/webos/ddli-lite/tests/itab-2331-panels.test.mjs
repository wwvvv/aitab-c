import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {adaptItabSettingsPanel, iconPanelPath, searchPanelPath, settingsPanelPaths, switchControlPath, sliderControlPath, elementPlusPath} from '../src/itab-2331-panels.mjs';
import {adaptItabSidebarModule} from '../src/itab-2331-sidebar.mjs';

const vendorRoot = new URL('../../../vendor/itab-2.3.31/', import.meta.url);

test('settings adapter pins original panels and shared controls', async () => {
 for (const panelPath of settingsPanelPaths) {
  const bytes = await readFile(new URL('.' + panelPath, vendorRoot));
  const adapted = adaptItabSettingsPanel(panelPath, bytes).toString();
  assert.throws(() => adaptItabSettingsPanel(panelPath, Buffer.from('changed')), /ITAB_PANEL_MODULE_CHANGED/);
  if (panelPath === searchPanelPath) {
   assert.ok(adapted.includes('const I=i(!1);'));
   assert.ok(!adapted.includes('const I=i(!0);s();'));
  } else if (panelPath === iconPanelPath) {
   assert.ok(adapted.includes('ddli-settings-row-card'));
   assert.ok(adapted.includes('class:"ddli-settings-action ddli-settings-danger"'));
  }
 }
});

test('compiled switch and slider pass their changing titles to the real controls', async () => {
 const node = (type, props, children) => ({type, props, children});
 const vue = {
  E: () => {}, G: node, I: node, V: String, S: () => null,
  W: node, M: (...objects) => Object.assign({}, ...objects), u: value => value,
  r: value => ({value}),
 };
 for (const [path, name] of [[switchControlPath, 'switch'], [sliderControlPath, 'slider']]) {
  const bytes = await readFile(new URL('.' + path, vendorRoot));
  const source = adaptItabSettingsPanel(path, bytes).toString()
   .replace(/import[^;]+;/g, '').replace(/export\{[^}]+\};/, 'globalThis.component=' + (name === 'switch' ? 'i' : 'j') + ';');
  const elementControl = {name};
  const context = {
   ...Object.fromEntries(Object.entries(vue).map(([key, value]) => [({
    E: name === 'switch' ? 'l' : 'a', G: 't', I: name === 'switch' ? 'o' : 'i',
    V: 'd', S: 'n', W: name === 'switch' ? 'm' : 'o',
    M: name === 'switch' ? 'n' : 'r', u: name === 'switch' ? 'r' : 'u',
    r: 'u',
   })[key], value])),
   e: elementControl, a: name === 'switch' ? () => {} : vue.E,
   s: (component, entries) => Object.assign(component, Object.fromEntries(entries)),
  };
  vm.runInNewContext(source, context);
  const props = {title: '图标大小', modelValue: 20, async: false};
  let emitted;
  const render = name === 'switch'
   ? context.component.setup(props, {emit: (...args) => { emitted = args; }})
   : () => context.component.render({$attrs: {min: 1, max: 99}}, null, props, {handleInput: value => { emitted = ['update:modelValue', value]; }});
  const first = name === 'switch' ? render({$attrs: {disabled: true}}) : render();
  const control = first.children.find(child => child?.type === elementControl);
  assert.equal(control.props['aria-label'], props.title);
  assert.equal(control.props['model-value'], 20);
  assert.equal(control.props[name === 'switch' ? 'disabled' : 'min'], name === 'switch' ? true : 1);
  control.props['onUpdate:modelValue'](21);
  assert.deepEqual(emitted, ['update:modelValue', 21]);
  props.title = '新的名称';
  const updated = name === 'switch' ? render({$attrs: {}}) : render();
  assert.equal(updated.children.find(child => child?.type === elementControl).props['aria-label'], '新的名称');
 }
});

test('compiled Element Plus slider forwards its label to the number input', async () => {
 const bytes = await readFile(new URL('.' + elementPlusPath, vendorRoot));
 const source = adaptItabSettingsPanel(elementPlusPath, bytes).toString();
 const start = source.indexOf('z.value?(te(),ae(B(Rw),');
 const end = source.indexOf(':fe("v-if",!0)', start) + ':fe("v-if",!0)'.length;
 assert.ok(start >= 0 && end > start);
 assert.ok(source.slice(start, end).includes('["aria-label","model-value","class","step"'));
 const context = {
  z: {value: true}, te: () => {}, ae: (type, props) => ({type, props}), B: value => value,
  Rw: {}, ee: 20, r: {e: value => value}, se: value => value, X: {value: 1}, v: false,
  e: {ariaLabel: '图标大小', showInputControls: true, min: 0, max: 100},
  Z: {value: 0}, A: {value: 'small'}, E: () => {}, y: () => {}, fe: () => null,
 };
 const render = () => vm.runInNewContext(source.slice(start, end), context);
 assert.equal(render().props['aria-label'], '图标大小');
 context.e.ariaLabel = '新的名称';
 assert.equal(render().props['aria-label'], '新的名称');
});

test('sidebar settings renders guest and signed-in account states', async () => {
 const path = '/chunks/index-fgyT6577.js';
 const bytes = await readFile(new URL('.' + path, vendorRoot));
 const source = adaptItabSidebarModule(path, bytes).toString();
 const render = new vm.Script(source.slice(source.indexOf('C("div",{class:"ddli-settings-account"}'),source.indexOf(',e[5]||(e[5]=C("p",{class:"bb w-full"}')));
 const node=(type,props,children)=>({type,props,children});
 for(const signedIn of [false,true]){
  const userInfo=signedIn?{_id:'member',username:'小林',avatar:'/member.png'}:{};
  const actions=[];
  const row=render.runInNewContext({C:node,x:node,u:'avatar',j:x=>x,w:String,t:{activeComp:{id:'account'}},
   r:{userInfo,tabClick:tab=>actions.push(tab.id),loginHandle:()=>actions.push('login')}});
  const [button]=row.children,[icon,name]=button.children;
  assert.equal(button.type,'button');assert.equal(name.children,signedIn?'小林':'个人信息');
  if(signedIn){assert.equal(icon.type,'avatar');assert.equal(icon.props.src,userInfo.avatar);}
  else assert.equal(icon.props['aria-hidden'],'true');
  button.props.onClick();assert.deepEqual(actions,[signedIn?'account':'login']);
 }
});

