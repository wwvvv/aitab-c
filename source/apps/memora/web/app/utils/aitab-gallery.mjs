export function createGalleryApi(onIdentityChange) {
  let owner, csrf = '', invalid = false, generation = 0;
  const controller = new AbortController();
  const changed = () => Object.assign(new Error('账号状态已变化，请重新打开相册'), { code: 'GALLERY_IDENTITY_CHANGED' });
  function invalidate() {
    if (invalid) return;
    invalid = true; csrf = ''; generation++; controller.abort(); onIdentityChange();
  }
  async function session() {
    if (invalid) throw changed();
    const epoch = generation;
    const response = await fetch('/dtab/auth/session', { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal, headers: { 'X-Dtab-Client': 'newtab-v1' } });
    const json = await response.json();
    if (epoch !== generation) throw changed();
    if (response.status !== 401 && (!response.ok || json.code !== 200)) throw new Error(json.msg || '登录状态读取失败');
    const next = response.status === 401 ? null : json.data?.user?.userId || null;
    if (owner !== undefined && owner !== next) { invalidate(); throw changed(); }
    owner = next;
    if (!next) { csrf = ''; throw new Error('请先登录 AiTab 账号'); }
    if (!json.data?.csrfToken) throw new Error('登录状态读取失败');
    csrf = json.data.csrfToken;
  }
  async function request(path, method = 'GET', body) {
    await session();
    const epoch = generation;
    const headers = { 'X-Dtab-Client': 'newtab-v1' };
    if (method !== 'GET') headers['X-Dtab-CSRF'] = csrf;
    if (body !== undefined && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    const response = await fetch('/dtab/gallery' + path, { method, headers, body, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal });
    if (epoch !== generation) throw changed();
    if (response.status === 401) { invalidate(); throw changed(); }
    const json = await response.json();
    if (epoch !== generation) throw changed();
    if (!response.ok || json.code !== 200) throw Object.assign(new Error(json.msg || '相册请求失败'), { status: response.status });
    await session();
    if (epoch !== generation) throw changed();
    return json.data;
  }
  return {
    session,
    dispose() { invalid = true; generation++; csrf = ''; controller.abort(); },
    config: () => request('/config'), albums: () => request('/albums'),
    photos: params => request('/photos?' + new URLSearchParams(params)),
    createAlbum: name => request('/albums', 'POST', { name }),
    renameAlbum: (id, name) => request('/albums/' + encodeURIComponent(id), 'PATCH', { name }),
    deleteAlbum: id => request('/albums/' + encodeURIComponent(id), 'DELETE', {}),
    renamePhoto: (id, name) => request('/photos/' + encodeURIComponent(id), 'PATCH', { name }),
    actions: body => request('/photos/actions', 'POST', body),
    upload(file, thumbnail, albumId) { const form = new FormData(); form.append('file', file); form.append('thumbnail', thumbnail, 'thumbnail.jpg'); if (albumId) form.append('albumId', albumId); return request('/photos', 'POST', form); },
  };
}
export function adaptGalleryPhotos(photos) {
  return photos.filter(photo => photo.state === 'ready').map(photo => ({
    ...photo,
    title: photo.name,
    originalUrl: photo.url,
    fileSize: photo.size,
    aspectRatio: photo.width > 0 && photo.height > 0 ? photo.width / photo.height : undefined,
  }));
}

export async function galleryThumbnail(file) {
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 100000000) throw new Error('图片像素超过限制');
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法生成缩略图');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size > 512 * 1024) throw new Error('无法生成符合要求的缩略图');
    return blob;
  } finally { bitmap.close(); }
}
