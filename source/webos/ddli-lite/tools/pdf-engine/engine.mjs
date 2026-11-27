import { Worker } from 'node:worker_threads';

export const operations = Object.freeze([
  'images-to-pdf', 'pdf-to-images', 'merge-pdf', 'split-pdf', 'image-ocr',
  'compress-pdf', 'pdf-to-word', 'pdf-to-excel', 'pdf-to-ppt',
]);
export const limits = Object.freeze({ maxBytes: 15 * 1024 * 1024, maxFiles: 20,
  maxPages: 50, timeoutMs: 60_000, maxOutputBytes: 64 * 1024 * 1024,
  maxImagePixels: 16_000_000, maxRenderPixels: 4_000_000 });
export class PdfEngineError extends Error {
  constructor(code, message) { super(message); this.name = 'PdfEngineError'; this.code = code; }
}
const fail = (code, message) => { throw new PdfEngineError(code, message); };

// Grammar is bounded before parsing; indices are never clipped to the document.
export function pageIndices(value, count) {
  if (typeof value !== 'string' || !value.length || value.length > 32)
    fail('INVALID_INPUT', 'Page range must be a string of 1 to 32 characters.');
  if (value === 'all' || value === '0-0') return Array.from({ length: count }, (_, i) => i);
  const match = /^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(value);
  if (!match || match[0] !== value) fail('INVALID_INPUT', 'Invalid page range.');
  const first = Number(match[1]), last = Number(match[2] ?? match[1]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first > last || last > count)
    fail('INVALID_INPUT', 'Page range is reversed or outside the document.');
  return Array.from({ length: last - first + 1 }, (_, i) => first - 1 + i);
}

export function validateOptions(operation, options, fileCount) {
  if (!options || typeof options !== 'object' || Array.isArray(options) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(options)))
    fail('INVALID_INPUT', 'options must be a plain object.');
  const allowed = {
    pageRange: ['pdf-to-word', 'pdf-to-excel', 'pdf-to-ppt', 'pdf-to-images'],
    splitRanges: ['split-pdf'], ranges: ['merge-pdf'],
    imageFormat: ['pdf-to-images'], dpi: ['pdf-to-images'],
  };
  const clean = {};
  for (const key of Reflect.ownKeys(options)) {
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (!Object.hasOwn(allowed, key) || !Object.hasOwn(descriptor, 'value'))
      fail('INVALID_INPUT', 'Unknown option or accessor.');
    if (!allowed[key].includes(operation))
      fail('INVALID_INPUT', 'Option is not supported for this operation.');
    const value = descriptor.value;
    const rangeCopy = [];
    if (key === 'pageRange') pageIndices(value, limits.maxPages);
    if (key === 'splitRanges') {
      if (typeof value !== 'string' || !value.length || value.length > 1024)
        fail('INVALID_INPUT', 'splitRanges must be a string of 1 to 1024 characters.');
      const groups = value.split(',');
      if (groups.length > limits.maxPages) fail('INVALID_INPUT', 'At most 50 groups are allowed.');
      groups.forEach(range => pageIndices(range, limits.maxPages));
    }
    if (key === 'ranges') {
      if (!Array.isArray(value) || value.length !== fileCount)
        fail('INVALID_INPUT', 'ranges must contain one range per file.');
      for (let i = 0; i < value.length; i++) {
        const item = Object.getOwnPropertyDescriptor(value, String(i));
        if (!item || !Object.hasOwn(item, 'value')) fail('INVALID_INPUT', 'ranges must not contain holes or accessors.');
        pageIndices(item.value, limits.maxPages);
        rangeCopy.push(item.value);
      }
    }
    if (key === 'imageFormat' && value !== 'jpg' && value !== 'png')
      fail('INVALID_INPUT', 'imageFormat must be jpg or png.');
    if (key === 'dpi' && (typeof value !== 'number' || !Number.isFinite(value) || value < 72 || value > 300))
      fail('INVALID_INPUT', 'dpi must be a finite number from 72 to 300.');
    clean[key] = key === 'ranges' ? rangeCopy : value;
  }
  return clean;
}

// No paths, URLs, streams, filesystem writes or caller-owned transferable buffers.
export async function convertPdf({ operation, files, signal, options = {} } = {}) {
  if (!operations.includes(operation)) fail('UNSUPPORTED_OPERATION', 'Operation is not implemented.');
  if (signal !== undefined && !(signal instanceof AbortSignal)) fail('INVALID_INPUT', 'signal must be an AbortSignal.');
  if (signal?.aborted) fail('ABORTED', 'Conversion cancelled.');
  if (!Array.isArray(files) || !files.length) fail('INVALID_INPUT', 'files must be a nonempty array.');
  if (files.length > limits.maxFiles) fail('LIMIT_EXCEEDED', 'At most 20 files are allowed.');
  if (!['images-to-pdf', 'merge-pdf'].includes(operation) && files.length !== 1)
    fail('INVALID_INPUT', 'This operation requires exactly one input file.');
  options = validateOptions(operation, options, files.length);
  let total = 0;
  for (const file of files) {
    if (!file || typeof file.name !== 'string' || !file.name.length || file.name.length > 255 ||
        /[\\/:\x00-\x1f]/.test(file.name) || file.name === '.' || file.name === '..' ||
        !(file.bytes instanceof Uint8Array) || !file.bytes.length ||
        (typeof SharedArrayBuffer !== 'undefined' && file.bytes.buffer instanceof SharedArrayBuffer))
      fail('INVALID_INPUT', 'Each file needs a basename and nonempty Uint8Array bytes.');
    total += file.bytes.byteLength;
    if (total > limits.maxBytes) fail('LIMIT_EXCEEDED', 'Total input exceeds 15 MiB.');
  }
  return new Promise((resolve, reject) => {
    let worker, timer, settled = false;
    const finish = async (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (worker) await worker.terminate().catch(() => {});
      error ? reject(error) : resolve(result);
    };
    const abort = () => void finish(new PdfEngineError('ABORTED', 'Conversion cancelled.'));
    try {
      worker = new Worker(new URL('./worker.mjs', import.meta.url), {
        workerData: { operation, options, files: files.map(f => ({ name: f.name, bytes: new Uint8Array(f.bytes) })) },
        resourceLimits: { maxOldGenerationSizeMb: 256 },
        // Prevent dependency diagnostics leaking document content to host logs.
        stdout: true, stderr: true,
      });
      worker.stdout.resume(); worker.stderr.resume();
      timer = setTimeout(() => void finish(new PdfEngineError('TIMEOUT', 'Conversion exceeded 60 seconds.')), limits.timeoutMs);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      worker.once('message', message => void finish(message.error ?
        new PdfEngineError(message.error.code, message.error.message) : null, message.result));
      worker.once('error', () => void finish(new PdfEngineError('ENGINE_FAILURE', 'Conversion worker failed.')));
      worker.once('exit', () => { if (!settled) void finish(new PdfEngineError('ENGINE_FAILURE', 'Conversion worker exited without output.')); });
    } catch { void finish(new PdfEngineError('ENGINE_FAILURE', 'Cannot start conversion worker.')); }
  });
}

// Capability discovery does not advertise OCR when its pinned local models are absent.
export async function availableOperations(){
 const {verifyOcrModels,ocrModelDirectory}=await import('./ocr-models.mjs');
 try{await verifyOcrModels(ocrModelDirectory());return [...operations];}
 catch{return operations.filter(operation=>operation!=='image-ocr');}
}
