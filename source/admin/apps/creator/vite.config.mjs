import {fileURLToPath} from 'node:url';

export default {
  root: fileURLToPath(new URL('./', import.meta.url)),
  base: '/creator/',
  publicDir: false,
  build: {outDir: fileURLToPath(new URL('../../../../artifacts/creator-site', import.meta.url))},
};
