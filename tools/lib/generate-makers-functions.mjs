import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {FORWARD_EXACT, FORWARD_PREFIXES} from '../../source/makers/edge-functions/_lib/origin-proxy.js';

export function defaultMakersRoot(repoRoot) {
  return path.join(repoRoot, 'source/makers');
}

function importPathFrom(fileRelative) {
  const depth = fileRelative.split('/').length - 1;
  const prefix = depth === 0 ? './' : '../'.repeat(depth);
  return `${prefix}_lib/origin-proxy.js`;
}

export function plannedFunctionFiles() {
  const files = new Set();
  for (const exact of FORWARD_EXACT) {
    if (exact.endsWith('/')) files.add(`${exact.slice(1)}index.js`);
    else files.add(`${exact.slice(1)}.js`);
  }
  for (const prefix of FORWARD_PREFIXES) {
    const base = prefix.slice(1);
    files.add(`${base}.js`);
    files.add(`${base}/index.js`);
    files.add(`${base}/[[default]].js`);
  }
  return [...files].sort();
}

export function stubSource(fileRelative) {
  return `export {onRequest} from '${importPathFrom(fileRelative)}';\n`;
}

export async function writeMakersFunctionStubs(makersRoot) {
  const functionsRoot = path.join(makersRoot, 'edge-functions');
  const written = [];
  for (const relative of plannedFunctionFiles()) {
    const full = path.join(functionsRoot, relative);
    await mkdir(path.dirname(full), {recursive: true});
    await writeFile(full, stubSource(relative));
    written.push(relative);
  }
  return written;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
  const written = await writeMakersFunctionStubs(defaultMakersRoot(repoRoot));
  console.log(JSON.stringify({ok: true, written: written.length}, null, 2));
}
