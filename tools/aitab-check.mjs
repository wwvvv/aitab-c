#!/usr/bin/env node
import {readFile, readdir, lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectPackage, assertInspectable} from '../source/workers/src/packages/inspect.mjs';

import {MAX_ENTRIES, MAX_FILE_BYTES, MAX_TOTAL_BYTES} from '../source/workers/src/packages/zip.mjs';
import {buildZip} from './p8-package.mjs';
const maxZipBytes = 210 * 1024 * 1024;
async function directoryZip(root) {
  const entries = [];
  let total = 0, count = 0;
  async function walk(dir, prefix = '') {
    for (const item of await readdir(dir, {withFileTypes: true})) {
      const name = prefix ? `${prefix}/${item.name}` : item.name, full = path.join(dir, item.name), stat = await lstat(full);
      if (++count > MAX_ENTRIES) throw Object.assign(new Error('条目数超限'), {code:'ZIP_ENTRY_LIMIT',path:name});
      if (stat.isSymbolicLink()) throw Object.assign(new Error(`symlinks are not supported: ${name}`), {code: 'DIRECTORY_SYMLINK', path: name});
      if (stat.isDirectory()) await walk(full, name);
      else if (stat.isFile()) {
        if (stat.size > MAX_FILE_BYTES || (total += stat.size) > MAX_TOTAL_BYTES) throw Object.assign(new Error('文件大小超限'), {code:stat.size > MAX_FILE_BYTES ? 'ZIP_FILE_TOO_LARGE' : 'ZIP_TOTAL_TOO_LARGE',path:name});
        entries.push({name, data: await readFile(full)});
      } else throw Object.assign(new Error(`unsupported filesystem entry: ${name}`), {code: 'DIRECTORY_ENTRY_UNSUPPORTED', path: name});
    }
  }
  await walk(root);
  return buildZip(entries);
}
function usage() { process.stderr.write('Usage: node aitab-check.mjs <zip-or-directory>\n'); process.exitCode = 2; }
async function main() {
  if (process.argv.length !== 3) return usage();
  try {
    const target = path.resolve(process.argv[2]), stat = await lstat(target);
    if (stat.isSymbolicLink()) throw Object.assign(new Error('input symlinks are not supported'), {code: 'INPUT_SYMLINK'});
    if (stat.isFile() && stat.size > maxZipBytes) throw Object.assign(new Error('zip 大小超限'), {code:'PACKAGE_TOO_LARGE'});
    const bytes = stat.isDirectory() ? await directoryZip(target) : stat.isFile() ? await readFile(target) : (() => { throw Object.assign(new Error('input must be a ZIP file or directory'), {code: 'INPUT_TYPE'}); })();
    const report = inspectPackage(bytes);
    try { assertInspectable(report); } catch (error) {
      const errors = report.errors?.length ? report.errors : [{code: error.code || 'PACKAGE_INVALID', path: error.path || error.file || '', message: error.message}];
      process.stdout.write(JSON.stringify({ok: false, errors, warnings: report.warnings || [], summary: {entries: report.counts.entries, totalBytes: report.counts.totalBytes, entry: report.entry.name, devices: report.devices}}) + '\n'); process.exitCode = 1; return;
    }
    process.stdout.write(JSON.stringify({ok: true, errors: report.errors || [], warnings: report.warnings || [], summary: {entries: report.counts.entries, totalBytes: report.counts.totalBytes, entry: report.entry.name, devices: report.devices}}) + '\n'); process.exitCode = 0;
  } catch (error) {
    process.stdout.write(JSON.stringify({ok: false, errors: [{code: error.code || 'PACKAGE_INVALID', path: error.path || error.file || '', message: error.message}], warnings: [], summary: null}) + '\n'); process.exitCode = 1;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
