import { createApiClient } from './api-client.mjs';

const maxSingleUploadBytes = 100 * 1024 * 1024;

export async function uploadPlatformFile({
  file, appId, projectId, purpose = 'asset', referencePurpose,
  fetchImpl = globalThis.fetch, csrfToken, signal,
}) {
  if (!file?.size || file.size > maxSingleUploadBytes) throw Error('请选择 100 MiB 以内的非空文件');
  if (!file.type) throw Error('缺少文件类型');

  const send = (url, init) => fetchImpl(url, { ...init, signal });
  const { platform } = createApiClient({ fetchImpl: send });
  csrfToken ??= (await platform('/auth/session'))?.csrfToken;
  const post = (path, input) => platform(path, { method: 'POST', input, csrfToken });
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const { uploadId, mode, put } = await post('/uploads', { appId, purpose, size: file.size, contentType: file.type, sha256 });
  if (!uploadId || mode !== 'single' || !put?.url || put.method !== 'PUT') throw Error('上传初始化失败');

  const uploaded = await send(put.url, {
    method: 'PUT', headers: put.headers, body: file,
    credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
  }).catch(() => {
    signal?.throwIfAborted();
    throw Error('文件上传失败，请检查网络后重试');
  });
  if (!uploaded.ok) throw Error(`文件上传失败（${uploaded.status}）`);

  await post(`/uploads/${encodeURIComponent(uploadId)}/finalize`);
  const registered = await post('/files', { uploadId, appId, projectId });
  if (!registered?.fileId) throw Error('文件登记失败');
  if (referencePurpose) {
    await post(`/files/${encodeURIComponent(registered.fileId)}/references`, { appId, projectId, purpose: referencePurpose });
  }
  return registered;
}
