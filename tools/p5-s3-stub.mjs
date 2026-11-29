// Local stand-in for the R2 S3 endpoint.
//
// It re-implements SigV4 verification from scratch rather than importing the
// module under test: if both sides shared the implementation, a wrong canonical
// request would validate against itself and the acceptance run would prove
// nothing.
//
// It implements only what the upload path uses: single PUT (with a checksum the
// store verifies against the bytes it read), HEAD, multipart create/part/list/
// complete/abort, and DELETE. Bodies are hashed as they stream in and discarded.
//
// `/__test/put` writes an object without a signature. It exists so a test can
// produce the one situation the upload path cannot produce for itself: an object
// whose bytes disagree with the record that points at it.
//
// Usage: node tools/p5-s3-stub.mjs --port 19000 --vars runtime/workers/.dev.vars [--cors-origin http://localhost:5173]
import {createServer} from 'node:http';
import {createHash, createHmac, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {deserialize, serialize} from 'node:v8';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const port = Number(arg('port', '19000'));
const varsPath = arg('vars', 'runtime/workers/.dev.vars');
const corsOrigin = arg('cors-origin', '');
const preview = argv.includes('--local-preview');
const directory = preview ? arg('objects', '') : '';
if (preview && (corsOrigin !== 'http://localhost:19442' || !directory)) throw Error('Invalid local preview storage configuration');


function loadVars(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at === -1) continue;
    const value = trimmed.slice(at + 1).trim();
    // .dev.vars may quote a value; wrangler strips the quotes, so a host-side
    // reader has to strip them too or the URL gains a leading quote character.
    out[trimmed.slice(0, at).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

const vars = preview ? process.env : loadVars(varsPath);
const accessKeyId = vars.R2_ACCESS_KEY_ID || '';
const secretKey = vars.R2_SECRET_ACCESS_KEY || '';
const bucket = vars.R2_UPLOAD_BUCKET || 'aitab-uploads';

const objects = new Map();   // key -> {size, contentType, sha256, etag}
const uploads = new Map();   // uploadId -> {key, contentType, parts: Map, hasher}

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const md5 = (value) => createHash('md5').update(value).digest('hex');
const b64hex = (value) => Buffer.from(String(value), 'base64').toString('hex');

if (directory) mkdirSync(directory, {recursive:true});
const objectPath = key => path.join(directory, sha256(key));
function storeObject(key, value) {
  if (!directory) return objects.set(key, value);
  const file = objectPath(key), pending = `${file}.${randomUUID()}.part`;
  writeFileSync(pending, serialize(value), {flag:'wx',mode:0o600});
  renameSync(pending, file);
}
function loadObject(key) {
  if (!directory) return objects.get(key);
  const file = objectPath(key);
  if (existsSync(file)) return deserialize(readFileSync(file));
}
function removeObject(key) {
  if (!directory) return objects.delete(key);
  const file = objectPath(key);
  if (!existsSync(file)) return false;
  unlinkSync(file);
  return true;
}

// RFC 3986, matching what a signing client must produce.
const enc = (value) => encodeURIComponent(value).replace(/[!*'()]/g, (c) =>
  `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function canonicalQuery(search) {
  const params = [];
  for (const [k, v] of new URLSearchParams(search)) {
    if (k === 'X-Amz-Signature') continue;
    params.push([enc(k), enc(v)]);
  }
  return params
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function stringToSign(verb, path, query, headers, now) {
  const names = [...headers.keys()].sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers.get(n)}\n`).join('');
  const request = [
    verb, path, query, canonicalHeaders, names.join(';'), 'UNSIGNED-PAYLOAD',
  ].join('\n');
  const short = now.slice(0, 8);
  return {
    value: ['AWS4-HMAC-SHA256', now, `${short}/auto/s3/aws4_request`, sha256(request)].join('\n'),
    scope: `${short}/auto/s3/aws4_request`,
  };
}

function sign(key, value) {
  return createHmac('sha256', key).update(value).digest();
}

function signatureFor(secret, scope, toSign) {
  const short = scope.slice(0, 8);
  const key = sign(sign(sign(sign(`AWS4${secret}`, short), 'auto'), 's3'), 'aws4_request');
  return createHmac('sha256', key).update(toSign).digest('hex');
}

// Returns null when the request authenticates, or a short reason when it does not.
function verify(req, url) {
  if (!accessKeyId || !secretKey) return 'stub credentials missing';

  const query = url.searchParams;
  if (query.has('X-Amz-Signature')) {
    const signedHeaders = (query.get('X-Amz-SignedHeaders') || '').split(';').filter(Boolean);
    if (!signedHeaders.includes('host')) return 'host is not signed';
    const headers = new Map();
    for (const name of signedHeaders) {
      const value = name === 'host'
        ? (req.headers.host || '')
        : String(req.headers[name] || '').trim();
      if (!value) return `signed header ${name} absent`;
      headers.set(name, value);
    }
    const amzDate = query.get('X-Amz-Date') || '';
    const {value, scope} = stringToSign(req.method, url.pathname, canonicalQuery(url.search), headers, amzDate);
    const expected = signatureFor(secretKey, scope, value);
    if (expected !== query.get('X-Amz-Signature')) return 'signature mismatch';
    const expires = Number(query.get('X-Amz-Expires') || '0');
    if (!(expires > 0)) return 'no expiry';
    const issued = Date.parse(amzDate.replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));
    if (!Number.isFinite(issued)) return 'bad date';
    if (issued + expires * 1000 < Date.now()) return 'signature expired';
    return null;
  }

  const auth = req.headers.authorization || '';
  const match = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=([a-f0-9]{64})$/.exec(auth);
  if (!match) return 'no signature';
  const [, keyId, scope, list, given] = match;
  if (keyId !== accessKeyId) return 'unknown key';
  const headers = new Map();
  for (const name of list.split(';')) {
    const value = name === 'host' ? (req.headers.host || '') : String(req.headers[name] || '').trim();
    if (!value) return `signed header ${name} absent`;
    headers.set(name, value);
  }
  const amzDate = String(req.headers['x-amz-date'] || '');
  const {value} = stringToSign(req.method, url.pathname, canonicalQuery(url.search), headers, amzDate);
  if (signatureFor(secretKey, scope, value) !== given) return 'signature mismatch';
  return null;
}

function splitPath(url) {
  const segments = url.pathname.split('/').filter(Boolean);
  const name = segments.shift() || '';
  return {bucketName: name, key: segments.join('/')};
}

function send(res, status, body = '', headers = {}) {
  res.writeHead(status, {'Content-Type': 'application/xml', ...headers});
  res.end(body);
}

// Streams the body once: length, sha256 and md5, no retained bytes. `tap` sees
// every chunk, which is how a multipart upload keeps one running hash of the
// whole object while each part is also digested on its own.
function consume(req, tap) {
  return new Promise((resolve, reject) => {
    const sha = createHash('sha256');
    const md5sum = createHash('md5');
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      sha.update(chunk);
      md5sum.update(chunk);
      chunks.push(chunk);
      if (tap) tap(chunk);
    });
    req.on('end', () => resolve({
      size,
      sha256: sha.digest('hex'),
      etag: md5sum.digest('hex'),
      // Bytes are kept so a later GET can honour Range and re-verify a digest
      // against what was actually stored, not against what was declared.
      buffer: Buffer.concat(chunks, size),
    }));
    req.on('error', reject);
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const origin = req.headers.origin;
  if (preview && url.pathname.startsWith('/__test/')) return send(res, 404);
  if (preview && origin && (origin !== corsOrigin || !['OPTIONS','PUT'].includes(req.method))) return send(res, 403);
  if (corsOrigin && origin === corsOrigin && req.method === 'OPTIONS' &&
      !url.pathname.startsWith('/__test/')) {
    if (req.headers['access-control-request-method'] !== 'PUT') return send(res, 403);
    return send(res, 204, '', {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'PUT',
      'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    });
  }
  const corsHeaders = corsOrigin && origin === corsOrigin && (!preview || req.method === 'PUT') && !url.pathname.startsWith('/__test/')
    ? {'Access-Control-Allow-Origin': corsOrigin, 'Vary': 'Origin'}
    : {};
  const reply = (status, body = '', headers = {}) =>
    send(res, status, body, {...corsHeaders, ...headers});

  // Test-only injection: writes an object with no signature so a test can build
  // a record/object disagreement that the upload path itself refuses to create.
  if (url.pathname === '/__test/put' && req.method === 'POST') {
    const key = url.searchParams.get('key') || '';
    const body = await consume(req);
    objects.set(key, {
      size: body.size,
      contentType: url.searchParams.get('type') || 'application/octet-stream',
      sha256: body.sha256,
      etag: body.etag,
      body: body.buffer,
    });
    return send(res, 200, JSON.stringify({key, size: body.size, sha256: body.sha256}));
  }

  if (url.pathname === '/__test/state' && req.method === 'GET') {
    return send(res, 200, JSON.stringify({
      objects: [...objects.entries()].map(([key, value]) => ({key, ...value})),
      uploads: [...uploads.keys()],
    }));
  }

  const failure = verify(req, url);
  if (failure) return reply(403, `<Error><Code>SignatureDoesNotMatch</Code><Message>${failure}</Message></Error>`);

  const {bucketName, key} = splitPath(url);
  if (bucketName !== bucket) return reply(404, '<Error><Code>NoSuchBucket</Code></Error>');
  if (!key) return reply(400, '<Error><Code>InvalidRequest</Code></Error>');

  // CreateMultipartUpload
  if (req.method === 'POST' && url.searchParams.has('uploads')) {
    await consume(req);
    const id = randomUUID().replace(/-/g, '');
    uploads.set(id, {
      key,
      contentType: String(req.headers['content-type'] || ''),
      parts: new Map(),
      hasher: createHash('sha256'),
      next: 1,
    });
    return reply(200,
      `<InitiateMultipartUploadResult><Bucket>${bucket}</Bucket><Key>${key}</Key>` +
      `<UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
  }

  // UploadPart
  if (req.method === 'PUT' && url.searchParams.has('uploadId')) {
    const upload = uploads.get(url.searchParams.get('uploadId'));
    if (!upload) return reply(404, '<Error><Code>NoSuchUpload</Code></Error>');
    const number = Number(url.searchParams.get('partNumber'));
    if (!Number.isInteger(number) || number < 1 || number > 10000) {
      return reply(400, '<Error><Code>InvalidPart</Code></Error>');
    }
    // Parts are expected in order: the running hash is only correct that way.
    const body = await consume(req, number === upload.next ? (chunk) => upload.hasher.update(chunk) : undefined);
    if (number !== upload.next) {
      return reply(400, `<Error><Code>InvalidPartOrder</Code><Message>expected ${upload.next}</Message></Error>`);
    }
    upload.parts.set(number, {etag: body.etag, size: body.size, sha256: body.sha256, buffer: body.buffer});
    upload.next += 1;
    return reply(200, '', {ETag: `"${body.etag}"`});
  }

  // ListParts
  if (req.method === 'GET' && url.searchParams.has('uploadId')) {
    const upload = uploads.get(url.searchParams.get('uploadId'));
    if (!upload) return reply(404, '<Error><Code>NoSuchUpload</Code></Error>');
    const parts = [...upload.parts.entries()].sort((a, b) => a[0] - b[0]).map(([number, part]) =>
      `<Part><PartNumber>${number}</PartNumber><ETag>&quot;${part.etag}&quot;</ETag>` +
      `<Size>${part.size}</Size></Part>`).join('');
    return reply(200,
      `<ListPartsResult><Key>${upload.key}</Key><UploadId>${url.searchParams.get('uploadId')}</UploadId>` +
      `${parts}</ListPartsResult>`);
  }

  // CompleteMultipartUpload. The full-object checksum in the header is compared
  // with the hash this stub built while the parts streamed in, so a declared
  // digest that does not match the bytes is refused before the object exists.
  if (req.method === 'POST' && url.searchParams.has('uploadId')) {
    const id = url.searchParams.get('uploadId');
    const upload = uploads.get(id);
    if (!upload) return reply(404, '<Error><Code>NoSuchUpload</Code></Error>');
    await consume(req);
    const declared = String(req.headers['x-amz-checksum-sha256'] || '');
    const ordered = [...upload.parts.entries()].sort((a, b) => a[0] - b[0]);
    if (!ordered.length || ordered.length !== upload.parts.size) {
      return reply(400, '<Error><Code>InvalidPart</Code></Error>');
    }
    const total = ordered.reduce((sum, [, part]) => sum + part.size, 0);
    const whole = upload.hasher.digest('hex');
    if (declared && b64hex(declared) !== whole) {
      return reply(400,
        `<Error><Code>BadDigest</Code><Message>declared ${b64hex(declared)} != ${whole}</Message></Error>`);
    }
    const etag = `${md5(ordered.map(([n, p]) => `${n}:${p.etag}`).join(','))}-${ordered.length}`;
    storeObject(upload.key, {
      size: total,
      contentType: upload.contentType,
      sha256: whole,
      etag,
      body: Buffer.concat(ordered.map(([, part]) => part.buffer), total),
    });
    uploads.delete(id);
    return reply(200,
      `<CompleteMultipartUploadResult><Key>${upload.key}</Key><ETag>"${etag}"</ETag>` +
      `<Size>${total}</Size></CompleteMultipartUploadResult>`);
  }

  if (req.method === 'DELETE' && url.searchParams.has('uploadId')) {
    const id = url.searchParams.get('uploadId');
    if (!uploads.delete(id)) return reply(404, '<Error><Code>NoSuchUpload</Code></Error>');
    return reply(204);
  }

  // Single PUT. The checksum header is verified against the bytes read, so an
  // object whose content disagrees with its declared digest never lands.
  if (req.method === 'PUT') {
    const body = await consume(req);
    const declared = req.headers['x-amz-checksum-sha256'];
    if (declared) {
      const expected = b64hex(declared);
      if (expected !== body.sha256) {
        return reply(400,
          `<Error><Code>BadDigest</Code><Message>declared ${expected} != ${body.sha256}</Message></Error>`);
      }
    }
    storeObject(key, {
      size: body.size,
      contentType: String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
      sha256: body.sha256,
      etag: body.etag,
      body: body.buffer,
    });
    return reply(200, '', {ETag: `"${body.etag}"`});
  }

  if (req.method === 'HEAD') {
    const object = loadObject(key);
    if (!object) return reply(404);
    return reply(200, '', {
      'Content-Length': String(object.size),
      'Content-Type': object.contentType,
      'Accept-Ranges': 'bytes',
      ETag: `"${object.etag}"`,
      ...(object.sha256 ? {'x-amz-checksum-sha256': Buffer.from(object.sha256, 'hex').toString('base64')} : {}),
    });
  }

  // Object GET with Range. A partial read is how a reader seeks into a book or a
  // player seeks into a video, so the stand-in answers 206 with a real slice
  // rather than the whole object or an empty body.
  if (req.method === 'GET') {
    const object = loadObject(key);
    if (!object) return reply(404, '<Error><Code>NoSuchKey</Code></Error>');
    const total = object.size;
    const base = {
      'Accept-Ranges': 'bytes',
      'Content-Type': object.contentType,
      ETag: `"${object.etag}"`,
    };
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, {...base, ...corsHeaders, 'Content-Length': String(total)});
      return res.end(object.body);
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    let start;
    let end;
    if (!match || (match[1] === '' && match[2] === '')) {
      res.writeHead(416, {...base, ...corsHeaders, 'Content-Range': `bytes */${total}`});
      return res.end();
    }
    if (match[1] === '') {
      // Suffix form: the last N bytes.
      start = Math.max(0, total - Number(match[2]));
      end = total - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= total) {
      res.writeHead(416, {...base, ...corsHeaders, 'Content-Range': `bytes */${total}`});
      return res.end();
    }
    const slice = object.body.subarray(start, end + 1);
    res.writeHead(206, {
      ...base,
      ...corsHeaders,
      'Content-Length': String(slice.length),
      'Content-Range': `bytes ${start}-${end}/${total}`,
    });
    return res.end(slice);
  }

  if (req.method === 'DELETE') {
    const existed = removeObject(key);
    return reply(existed ? 204 : 404);
  }

  return reply(405, '<Error><Code>MethodNotAllowed</Code></Error>');
});

const host = corsOrigin && !preview ? '127.0.0.1' : '0.0.0.0';
server.listen(port, host, () => {
  console.log(JSON.stringify({
    listening: `http://${host}:${port}`,
    bucket,
    signed: Boolean(accessKeyId && secretKey),
  }));
});
