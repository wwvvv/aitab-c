import {MAX_PACKAGE_BYTES, assertPackageSize} from './size.mjs';

export async function readPackageBody(request) {
  const declared = Number(request.headers.get('Content-Length'));
  assertPackageSize(declared);
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  let bytes = Buffer.alloc(0), used = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return bytes.subarray(0, used);
      const next = used + value.byteLength;
      assertPackageSize(next);
      if (next > bytes.length) {
        // A valid length avoids growth copies. Without one, bound both capacity
        // and the number of retained buffers, even for one-byte chunks.
        const hint = Number.isSafeInteger(declared) ? declared : 0;
        const capacity = Math.min(MAX_PACKAGE_BYTES, Math.max(next, hint, bytes.length * 2));
        const grown = Buffer.allocUnsafe(capacity);
        bytes.copy(grown, 0, 0, used);
        bytes = grown;
      }
      bytes.set(value, used);
      used = next;
    }
  } catch (error) {
    // A slow producer must not delay the 413 while its cancellation settles.
    void reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
