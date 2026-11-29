import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {defineConfig} from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwind from '@tailwindcss/vite';
import jsx from '@vitejs/plugin-vue-jsx';
import {viteTailwindReferencePlugin} from '../../internal/vite-config/src/plugins/tailwind-reference';
const here=(p:string)=>fileURLToPath(new URL(p,import.meta.url));
const pluginRequire=createRequire(new URL('../../packages/effects/plugins/package.json',import.meta.url));
export default defineConfig({
  root:here('./'), base:'/dashboard/',
  plugins:[vue(),jsx(),viteTailwindReferencePlugin(),tailwind()],
  resolve:{alias:{'#':here('./src'),'@aitab/ui':here('../../packages/aitab-ui/src/index.ts'),'vxe-table/lib/style.css':pluginRequire.resolve('vxe-table/lib/style.css'),'vxe-pc-ui/lib/style.css':pluginRequire.resolve('vxe-pc-ui/lib/style.css')},dedupe:['vue','vue-router','pinia']},
  build:{outDir:here('../../../../artifacts/open-review/dashboard'),emptyOutDir:true},
});
