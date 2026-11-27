import { parentPort, workerData } from 'node:worker_threads'

// One conversion per disposable worker: no private inputs or results on disk.
try {
  const { convertPdf } = await import('../tools/pdf-engine/engine.mjs')
  const result = await convertPdf({ ...workerData, signal: new AbortController().signal })
  if (!(result?.bytes instanceof Uint8Array) || result.bytes.byteLength > 15 * 1024 * 1024) {
    throw Object.assign(new Error('Output exceeds limit'), { status: 413 })
  }
  parentPort.postMessage({ result })
} catch (error) {
  const statuses={INVALID_INPUT:400,LIMIT_EXCEEDED:413,UNSUPPORTED_OPERATION:501,ABORTED:408,TIMEOUT:408}
  parentPort.postMessage({ error: { code: error?.code, status: statuses[error?.code] || ([400,408,413,422,501].includes(error?.status) ? error.status : 422) } })
}
