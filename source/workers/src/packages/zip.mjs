// Minimal ZIP reader for uploaded game packages.
//
// Only the central directory is parsed: the review decision needs the entry
// list (names, sizes, compression) plus the bytes of the small text files used
// for manifest and link checks. Nothing is extracted to disk, so a package can
// never write outside its own record.
//
// Deliberate limits, each of which is an acceptance check:
//   * one disk, no spans              (`entriesOnDisk === entriesTotal`, `diskNum === 0`)
//   * no encryption                   (flag bit 0 clear)
//   * no ZIP64                        (no 0xFFFFFFFF sentinel sizes)
//   * entry name is a relative POSIX path: no leading `/`, no `..`, no `\`,
//     no control characters, no drive letter, no trailing `/` on a file
//   * stored or deflated only
//
// Every rejection carries a code so the caller can report which rule fired
// instead of a generic "invalid package".

import {inflateRawSync} from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const EOCD_MIN = 22;
const CD_ENTRY_MIN = 46;
const ZIP64_SENTINEL = 0xffffffff;
const MAX_COMMENT = 0xffff;

export const MAX_ENTRIES = 5000;
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
export const MAX_NAME_BYTES = 512;

const fail = (code, message) => Object.assign(new Error(message), {code});

// Entry names are compared and stored as byte strings; decoding happens once,
// after the name has passed the path rules.
function decodeName(bytes) {
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw fail('ZIP_NAME_ENCODING', '包内文件名不是合法 UTF-8');
  }
}

function checkEntryName(name) {
  if (!name || name.length > MAX_NAME_BYTES) throw fail('ZIP_NAME_LENGTH', '包内文件名为空或过长');
  // A directory entry legitimately ends with `/`; strip it before the rules so
  // a folder cannot smuggle a traversal through `dir/../`.
  const bare = name.endsWith('/') ? name.slice(0, -1) : name;
  if (!bare) throw fail('ZIP_NAME_EMPTY', '包内存在空目录项');
  if (bare.startsWith('/') || /^[A-Za-z]:/.test(bare)) {
    throw fail('ZIP_NAME_ABSOLUTE', `包内路径为绝对路径：${bare}`);
  }
  if (bare.includes('\\')) throw fail('ZIP_NAME_BACKSLASH', `包内路径含反斜杠：${bare}`);
  if (/[\x00-\x1f\x7f]/.test(bare)) throw fail('ZIP_NAME_CONTROL', '包内路径含控制字符');
  const parts = bare.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw fail('ZIP_NAME_TRAVERSAL', `包内路径含非法段：${bare}`);
  }
  // Percent-encoded traversal is normalised by whoever serves the file, so it
  // would become a real traversal at read time.
  if (/%2e%2e|%2f|%5c/i.test(bare)) {
    throw fail('ZIP_NAME_ENCODED_TRAVERSAL', `包内路径含编码后的分隔符：${bare}`);
  }
  if (bare === '__aitab' || bare.startsWith('__aitab/')) {
    throw fail('ZIP_RESERVED_PATH', `包内路径使用平台保留目录：${bare}`);
  }
  return {name: bare, directory: name.endsWith('/')};
}

function readU16(buffer, offset) {
  return buffer.readUInt16LE(offset);
}
function readU32(buffer, offset) {
  return buffer.readUInt32LE(offset);
}

// Finds the end-of-central-directory record. The comment length is the only
// variable part, so the search walks backwards over plausible comment sizes.
function findEocd(buffer) {
  const start = Math.max(0, buffer.length - EOCD_MIN - MAX_COMMENT);
  for (let offset = buffer.length - EOCD_MIN; offset >= start; offset -= 1) {
    if (readU32(buffer, offset) !== EOCD_SIG) continue;
    const commentLength = readU16(buffer, offset + 20);
    if (offset + EOCD_MIN + commentLength === buffer.length) return offset;
  }
  throw fail('ZIP_EOCD_MISSING', '包不是有效的 ZIP 文件');
}

// Parses the central directory. Returns the entry list plus the offsets a
// caller needs to read one entry's stored bytes.
export function readZipDirectory(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < EOCD_MIN) {
    throw fail('ZIP_TOO_SMALL', '包体积小于最小 ZIP 结构');
  }
  const eocd = findEocd(buffer);
  const diskNumber = readU16(buffer, eocd + 4);
  const cdDisk = readU16(buffer, eocd + 6);
  const onDisk = readU16(buffer, eocd + 8);
  const total = readU16(buffer, eocd + 10);
  const cdSize = readU32(buffer, eocd + 12);
  const cdOffset = readU32(buffer, eocd + 16);

  if (diskNumber !== 0 || cdDisk !== 0) throw fail('ZIP_MULTI_DISK', '不支持分卷压缩包');
  if (onDisk !== total) throw fail('ZIP_SPANNED', '不支持跨盘压缩包');
  if (total > MAX_ENTRIES) throw fail('ZIP_ENTRY_LIMIT', `包内条目超过 ${MAX_ENTRIES} 个`);
  if (cdOffset === ZIP64_SENTINEL || cdSize === ZIP64_SENTINEL) {
    throw fail('ZIP64_UNSUPPORTED', '不支持 ZIP64 包');
  }
  if (cdOffset + cdSize > buffer.length) throw fail('ZIP_CD_TRUNCATED', '中央目录越界');

  const entries = [];
  let offset = cdOffset;
  let seen = 0;

  while (seen < total) {
    if (offset + CD_ENTRY_MIN > cdOffset + cdSize) {
      throw fail('ZIP_CD_TRUNCATED', '中央目录条目被截断');
    }
    if (readU32(buffer, offset) !== CD_SIG) {
      throw fail('ZIP_CD_BAD_ENTRY', '中央目录条目签名不正确');
    }
    const flags = readU16(buffer, offset + 8);
    const method = readU16(buffer, offset + 10);
    const compSize = readU32(buffer, offset + 20);
    const uncompSize = readU32(buffer, offset + 24);
    const nameLen = readU16(buffer, offset + 28);
    const extraLen = readU16(buffer, offset + 30);
    const commentLen = readU16(buffer, offset + 32);
    const localOffset = readU32(buffer, offset + 42);

    if (flags & 0x1) throw fail('ZIP_ENCRYPTED', '包内含加密条目');
    if (compSize === ZIP64_SENTINEL || uncompSize === ZIP64_SENTINEL || localOffset === ZIP64_SENTINEL) {
      throw fail('ZIP64_UNSUPPORTED', '不支持 ZIP64 包');
    }
    if (method !== 0 && method !== 8) {
      throw fail('ZIP_METHOD_UNSUPPORTED', `不支持的压缩方式：${method}`);
    }
    if (offset + CD_ENTRY_MIN + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw fail('ZIP_CD_TRUNCATED', '中央目录条目超出声明范围');
    }

    const rawName = buffer.subarray(offset + CD_ENTRY_MIN, offset + CD_ENTRY_MIN + nameLen);
    const {name, directory} = checkEntryName(decodeName(rawName));

    if (uncompSize > MAX_FILE_BYTES) {
      throw fail('ZIP_FILE_TOO_LARGE', `包内单文件超过 64MB：${name}`);
    }
    if (!directory && localOffset + 30 > buffer.length) {
      throw fail('ZIP_LOCAL_TRUNCATED', `条目本地头越界：${name}`);
    }

    entries.push({
      name,
      directory,
      method,
      compressedSize: compSize,
      size: uncompSize,
      localHeaderOffset: localOffset,
    });

    offset += CD_ENTRY_MIN + nameLen + extraLen + commentLen;
    seen += 1;
  }

  const totalBytes = entries.reduce((sum, entry) => sum + (entry.directory ? 0 : entry.size), 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw fail('ZIP_TOTAL_TOO_LARGE', `包解压总量超过 ${MAX_TOTAL_BYTES} 字节`);
  }

  const files = entries.filter((entry) => !entry.directory);
  const names = new Set();
  for (const entry of files) {
    // A case-insensitive filesystem would silently overwrite one of two entries
    // that differ only in case, and the reviewer would see a different file
    // from the one that runs.
    const key = entry.name.toLowerCase();
    if (names.has(key)) throw fail('ZIP_DUPLICATE_NAME', `包内存在重名条目：${entry.name}`);
    names.add(key);
  }

  return {entries, files, totalBytes, eocd};
}

// Reads one entry's bytes. Only stored (method 0) and deflated (method 8) are
// reachable, and the local header's own name length is trusted only after it
// matches the central directory: a crafted archive can disagree between the
// two, and the central directory is the copy that was validated.
export function readZipEntry(buffer, entry, {maxBytes = MAX_FILE_BYTES} = {}) {
  if (entry.directory) return Buffer.alloc(0);
  if (entry.size > maxBytes) throw fail('ZIP_ENTRY_TOO_LARGE', `条目超过读取上限：${entry.name}`);

  const at = entry.localHeaderOffset;
  if (readU32(buffer, at) !== 0x04034b50) {
    throw fail('ZIP_LOCAL_BAD_SIGNATURE', `条目本地头签名不正确：${entry.name}`);
  }
  const nameLen = readU16(buffer, at + 26);
  const extraLen = readU16(buffer, at + 28);
  const dataStart = at + 30 + nameLen + extraLen;
  if (dataStart + entry.compressedSize > buffer.length) {
    throw fail('ZIP_DATA_TRUNCATED', `条目数据越界：${entry.name}`);
  }
  const raw = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  const localName = buffer.subarray(at + 30, at + 30 + nameLen);
  if (localName.toString('utf8') !== entry.name) {
    throw fail('ZIP_NAME_MISMATCH', `条目名在本地头与中央目录不一致：${entry.name}`);
  }

  if (entry.method === 0) {
    if (raw.length !== entry.size) throw fail('ZIP_SIZE_MISMATCH', `条目大小与声明不符：${entry.name}`);
    return raw;
  }

  let inflated;
  try {
    // `maxOutputLength` bounds the allocator, so a declared-64MB entry that
    // inflates to gigabytes fails instead of filling memory.
    inflated = inflateRawSync(raw, {maxOutputLength: Math.max(1, entry.size)});
  } catch {
    throw fail('ZIP_INFLATE_FAILED', `条目解压失败：${entry.name}`);
  }
  // The declared size is checked after inflation: a match is what proves the
  // bytes are the ones the directory describes.
  if (inflated.length !== entry.size) {
    throw fail('ZIP_SIZE_MISMATCH', `条目解压后大小与声明不符：${entry.name}`);
  }
  return inflated;
}
