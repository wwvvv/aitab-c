import { resolve } from 'node:path';
import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Isolated HTML entry: do not inject the legacy app's inline bootstrap, login or service worker.
export default defineConfig({
  root: resolve(process.cwd(), 'open'),
  publicDir: false,
  plugins: [vue(), tailwind()],
  build: { outDir: resolve(process.cwd(), '../../../../artifacts/open-review'), emptyOutDir: true },
});
