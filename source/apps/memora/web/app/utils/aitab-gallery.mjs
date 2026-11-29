const appId = 'memora';
const projectPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const mimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const filePath = id => `/files/${encodeURIComponent(id)}`;
const contentPath = id => '/api/v1' + filePath(id) + '/content';

export function createGalleryApi(onIdentityChange, { uploadPlatformFile, fetchImpl = globalThis.fetch } = {}) {
  let owner, csrf = '', invalid = false;
  const controller = new AbortController();
  const changed = () => Object.assign(new Error('账号状态已变化，请重新打开相册'), { code: 'GALLERY_IDENTITY_CHANGED' });
  function dispose() { invalid = true; csrf = ''; controller.abort(); }
  function invalidate() {
    if (invalid) return;
    dispose();
    onIdentityChange();
  }
  async function request(path, method = 'GET', input) {
    if (invalid) throw changed();
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrf;
    if (input !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetchImpl('/api/v1' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: controller.signal, ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
    const body = await response.json();
    if (invalid) throw changed();
    if (!response.ok) {
      if (response.status === 401 && owner) { invalidate(); throw changed(); }
      throw Object.assign(new Error(response.status === 401 ? '请先登录 AiTab 账号' : body.error?.message || '相册请求失败'), { status: response.status });
    }
    return body.data;
  }
  async function session() {
    const next = await request('/auth/session');
    const id = next?.user?.id;
    if (typeof id !== 'string' || !id || typeof next.csrfToken !== 'string' || !next.csrfToken) throw Error('登录状态读取失败');
    if (owner !== undefined && owner !== id) { invalidate(); throw changed(); }
    owner = id;
    csrf = next.csrfToken;
    return owner;
  }

  async function photoOf(files, projectId) {
    const roles = await Promise.all(files.map(async file => {
      const { items } = await request(filePath(file.fileId) + '/references');
      const refs = items.filter(ref => !ref.removedAt && ref.appId === appId && ref.projectId === projectId && ['asset', 'cover'].includes(ref.purpose));
      return refs.length === 1 ? refs[0].purpose : null;
    }));
    const original = files[roles.indexOf('asset')];
    const thumb = files[roles.indexOf('cover')];
    if (!original || thumb?.contentType !== 'image/jpeg') return null;
    return {
      id: projectId, title: '照片', originalUrl: contentPath(original.fileId), thumbnailUrl: contentPath(thumb.fileId),
      fileSize: original.size, lastModified: original.createdAt,
    };
  }

  async function photos() {
    await session();
    const { items } = await request('/files?appId=' + appId);
    const grouped = new Map();
    for (const file of items.slice(0, 200)) {
      if (file.appId !== appId || file.ownerId !== owner || !projectPattern.test(file.projectId) || !mimeTypes.has(file.contentType) || file.status !== 'ready' || !file.liveReferences) continue;
      if (!grouped.has(file.projectId)) grouped.set(file.projectId, []);
      grouped.get(file.projectId).push(file);
    }
    const pairs = [...grouped.entries()].filter(([, files]) => files.length === 2);
    const result = [];
    for (let i = 0; i < pairs.length; i += 4) {
      const batch = await Promise.all(pairs.slice(i, i + 4).map(([projectId, files]) => photoOf(files, projectId)));
      result.push(...batch.filter(Boolean));
    }
    await session();
    return result;
  }

  async function upload(file, thumbnail) {
    if (!mimeTypes.has(file.type) || thumbnail.type !== 'image/jpeg') throw Error('请选择 JPG、PNG、GIF 或 WebP 图片');
    await session();
    const projectId = crypto.randomUUID();
    const options = { appId, projectId, fetchImpl, csrfToken: csrf, signal: controller.signal };
    const original = await uploadPlatformFile({ ...options, file });
    const thumb = await uploadPlatformFile({ ...options, file: thumbnail });
    const link = (id, purpose) => request(filePath(id) + '/references', 'POST', { appId, projectId, purpose });
    const { referenceId } = await link(original.fileId, 'asset');
    try {
      await link(thumb.fileId, 'cover');
    } catch (error) {
      if (!invalid) await request('/files/references/' + encodeURIComponent(referenceId), 'DELETE').catch(() => {});
      throw error;
    }
    await session();
  }
  return { session, photos, upload, dispose };
}

export async function galleryThumbnail(file) {
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 100000000) throw new Error('图片像素超过限制');
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('缩略图生成失败');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size > 512 * 1024) throw new Error('缩略图生成失败');
    return blob;
  } finally { bitmap.close(); }
}
