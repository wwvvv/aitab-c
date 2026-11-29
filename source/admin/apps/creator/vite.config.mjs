import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import vue from '@vitejs/plugin-vue';
import jsx from '@vitejs/plugin-vue-jsx';
import tailwind from '@tailwindcss/vite';
import {viteTailwindReferencePlugin} from '../../internal/vite-config/src/plugins/tailwind-reference.ts';
const requirePlugin=createRequire(new URL('../../packages/effects/plugins/package.json',import.meta.url));

export default {
  root: fileURLToPath(new URL('./', import.meta.url)),
  base: '/creator/',
  plugins:[vue(),jsx(),viteTailwindReferencePlugin(),tailwind()],
  resolve:{alias:{'vxe-table/lib/style.css':requirePlugin.resolve('vxe-table/lib/style.css'),'vxe-pc-ui/lib/style.css':requirePlugin.resolve('vxe-pc-ui/lib/style.css')},dedupe:['vue','vue-router','pinia']},
  publicDir: false,
  build: {
    outDir: fileURLToPath(new URL('../../../../artifacts/creator-site', import.meta.url)),
    rolldownOptions: {
      preserveEntrySignatures: 'allow-extension',
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          groups: [
            {name: 'antd', test: /[\\/]ant-design-vue[\\/]es[\\/]/, entriesAware: true, includeDependenciesRecursively: false, maxSize: 350_000},
            {name: 'vben', test: /[\\/]admin[\\/]packages[\\/]/, entriesAware: true, includeDependenciesRecursively: false, maxSize: 350_000},
            {name: 'vendor', test: /[\\/]node_modules[\\/]/, entriesAware: true, includeDependenciesRecursively: false, maxSize: 350_000},
          ],
        },
      },
    },
  },
};
