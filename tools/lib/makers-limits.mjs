import {readdir, stat} from 'node:fs/promises';
import path from 'node:path';

// 官方文档同时出现「25 MB」和排障页的「25 MiB」。校验按 25 MiB（25 * 1024 * 1024）执行，避免踩线。
export const MAKERS_MAX_FILES = 20000;
export const MAKERS_MAX_FILE_BYTES = 25 * 1024 * 1024;

function toPosix(relativePath) {
  const posix = String(relativePath).split(path.sep).join('/');
  const trimmed = posix.replace(/^\/+/, '');
  return trimmed ? `/${trimmed}` : '/';
}

export async function walkPublicFiles(directory) {
  const files = [];
  async function visit(current, relative = '') {
    const entries = await readdir(current, {withFileTypes: true});
    for (const entry of entries) {
      const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await visit(full, nextRelative);
        continue;
      }
      if (!entry.isFile()) continue;
      const info = await stat(full);
      files.push({
        relative: nextRelative,
        urlPath: toPosix(nextRelative),
        size: info.size,
        fullPath: full,
      });
    }
  }
  await visit(directory);
  return files;
}

export function inspectMakersLimits(files, options = {}) {
  const maxFiles = options.maxFiles ?? MAKERS_MAX_FILES;
  const maxFileBytes = options.maxFileBytes ?? MAKERS_MAX_FILE_BYTES;
  const oversized = files
    .filter((file) => file.size > maxFileBytes)
    .map((file) => ({
      path: file.urlPath || `/${file.relative}`,
      size: file.size,
      limitBytes: maxFileBytes,
      delivery: 'existing-dynamic-gateway',
    }))
    .sort((a, b) => b.size - a.size);
  const included = files.filter((file) => file.size <= maxFileBytes);
  const issues = [];
  if (included.length > maxFiles) {
    issues.push(`Makers 单项目文件数超限：拟上传 ${included.length} 个，上限 ${maxFiles}`);
  }
  return {
    ok: issues.length === 0,
    fileCount: files.length,
    includedCount: included.length,
    oversized,
    maxFiles,
    maxFileBytes,
    issues,
  };
}

export async function validateMakersPublicDir(directory, options = {}) {
  const files = await walkPublicFiles(directory);
  return {...inspectMakersLimits(files, options), files};
}
