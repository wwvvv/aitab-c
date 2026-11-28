// Builds ZIP archives for the P8 fixtures, and the good/bad packages the checks
// upload.
//
// Stored entries only: no compression means the bytes in the archive are the
// bytes the reader sees, so a fixture that claims a size can be verified by eye
// and a deliberate size mismatch is easy to construct. CRC32 is implemented
// here because a real reader rejects a wrong one and a fixture that lies about
// its own CRC would fail for the wrong reason.
//
// The fixtures exist to be rejected. Each one breaks exactly one rule, so a
// failure names the rule that is missing rather than "invalid package".
import {createHash} from 'node:crypto';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// `entries`: [{name, data, crcOverride?, sizeOverride?, method?}]
// Overrides exist so a fixture can claim a size or checksum it does not have.
export function buildZip(entries, {comment = ''} = {}) {
  const locals = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data ?? '');
    const method = entry.method ?? 0;
    if (method !== 0) throw new Error('fixtures use stored entries only');
    const crc = entry.crcOverride ?? crc32(data);
    const size = entry.sizeOverride ?? data.length;
    const compSize = entry.compressedSize ?? data.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);   // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc >>> 0, 14);
    local.writeUInt32LE(compSize, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    locals.push(local, nameBytes, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc >>> 0, 16);
    cd.writeUInt32LE(compSize, 20);
    cd.writeUInt32LE(size, 24);
    cd.writeUInt16LE(nameBytes.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);

    central.push(cd, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }

  const centralBuffer = Buffer.concat(central);
  const localBuffer = Buffer.concat(locals);
  const commentBytes = Buffer.from(comment, 'utf8');

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuffer.length, 12);
  eocd.writeUInt32LE(localBuffer.length, 16);
  eocd.writeUInt16LE(commentBytes.length, 20);

  return Buffer.concat([localBuffer, centralBuffer, eocd, commentBytes]);
}

export function manifest(overrides = {}) {
  return JSON.stringify({
    schemaVersion: 1,
    appId: 'fixture.puzzle',
    name: 'Fixture Puzzle',
    version: '1.0.0',
    entry: 'index.html',
    kind: 'game',
    permissions: [],
    devices: {desktop: 'fullscreen', mobile: 'viewport-fullscreen'},
    ...overrides,
  });
}

const INDEX = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fixture Puzzle</title>
<link rel="stylesheet" href="./game.css">
</head><body>
<canvas id="board" width="320" height="320"></canvas>
<script src="./game.js"></script>
</body></html>`;

const GAME_JS = `const board = document.getElementById('board');
const ctx = board.getContext('2d');
ctx.fillStyle = '#111';
ctx.fillRect(0, 0, 320, 320);
window.addEventListener('message', (event) => {
  if (event.data?.type === 'aitab.host.ready') ctx.fillStyle = '#2a2';
});`;

const GAME_CSS = `html,body{margin:0;height:100%;background:#111}canvas{display:block;margin:0 auto}`;

// The package a creator would upload. Every device the manifest claims is
// exercised by a target row in the acceptance run.
export function goodPackage({appId = 'fixture.puzzle', version = '1.0.0', extra = []} = {}) {
  return buildZip([
    {name: 'aitab.manifest.json', data: manifest({appId, version})},
    {name: 'index.html', data: INDEX},
    {name: 'game.js', data: GAME_JS},
    {name: 'game.css', data: GAME_CSS},
    {name: 'assets/tile.svg', data: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>'},
    ...extra,
  ]);
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

// ---------------------------------------------------------------------------
// One broken rule per fixture. The checker's error code is asserted against
// each, so a fixture that starts being accepted is a visible failure.
// ---------------------------------------------------------------------------

export const BAD_PACKAGES = {
  // No index.html at the declared entry path.
  missingEntry: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'game.js', data: GAME_JS},
  ]),

  // `../` in an entry name: the classic archive traversal.
  pathTraversal: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: '../../etc/evil.sh', data: '#!/bin/sh\nid\n'},
  ]),

  // Absolute path, which some extractors honour.
  absolutePath: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: '/etc/cron.d/evil', data: '* * * * * root id'},
  ]),

  // A script that fetches from a host. The game would phone home at runtime.
  externalLink: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: 'game.js', data: `${GAME_JS}\nfetch('https://telemetry.example.net/collect?d=' + document.title);`},
  ]),

  // Protocol-relative URL, which is the same request written differently.
  protocolRelative: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: 'game.js', data: `new Image().src = '//cdn.example.org/pixel.gif';`},
  ]),

  // A permission the platform does not implement.
  unknownPermission: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest({permissions: ['clipboard.write', 'filesystem.delete']})},
    {name: 'index.html', data: INDEX},
  ]),

  // The manifest disagrees with the release row being uploaded to.
  appIdMismatch: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest({appId: 'fixture.reader'})},
    {name: 'index.html', data: INDEX},
  ]),

  // No manifest at all; nothing declares an entry or a permission set.
  noManifest: () => buildZip([
    {name: 'index.html', data: INDEX},
    {name: 'game.js', data: GAME_JS},
  ]),

  // Two entries differing only in case. A case-insensitive filesystem picks one
  // arbitrarily, so the reviewed file and the running file can differ.
  duplicateName: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: 'Game.js', data: GAME_JS},
    {name: 'game.js', data: GAME_JS},
  ]),

  // A single entry over the per-file cap.
  oversizedEntry: () => buildZip([
    {name: 'aitab.manifest.json', data: manifest()},
    {name: 'index.html', data: INDEX},
    {name: 'assets/huge.bin', data: Buffer.alloc(65 * 1024 * 1024, 1)},
  ]),
};

// Replaces the bytes of an already-built archive while keeping the row's
// recorded digest: the object on disk is no longer the object that was approved.
export function tamper(buffer) {
  const copy = Buffer.from(buffer);
  // Flip one byte of the payload area. The CRC no longer matches, which is what
  // a reader notices; the digest mismatch is what the publish path notices.
  const at = Math.floor(copy.length / 2);
  copy[at] = copy[at] ^ 0xff;
  return copy;
}
