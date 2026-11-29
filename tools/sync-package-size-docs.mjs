import {readFile, writeFile} from 'node:fs/promises';
import {PACKAGE_SIZE_LABEL} from '../source/workers/src/packages/size.mjs';

// Sync current contracts only. Historical receipts and launch decisions keep
// the size actually tested or approved at the time.
export async function syncPackageSizeDocs() {
  for (const name of ['API_SDK.md','CREATOR_PUBLISHING.md','steps/P8.md','ACCEPTANCE.md','acceptance.json']) {
    const file = new URL(`../docs/platform-plan-v3/${name}`, import.meta.url);
    const text = await readFile(file, 'utf8');
    const next = text.replace(/上传 ZIP 上限：[\d.]+ MiB（[\d,]+ 字节）/g, `上传 ZIP 上限：${PACKAGE_SIZE_LABEL}`);
    if (next !== text) await writeFile(file, next);
  }
}
