// Pure App Center listing model shared by the browser UI and Node tests.
// Historical web catalogue records remain available to the backend for compatibility.
import {hasExternalIframe} from './external-iframe-components.mjs';
import {retiredComponents} from './retired-components.mjs';
import {appCoverUrl} from './app-cover-art.mjs';

// Public widget categories use a different vocabulary than the App Center sidebar.
// "创意/其他" have no counterpart, so they join the general utility category.
const NATIVE_CATEGORY = Object.freeze({
  efficiency: 'productivity', tool: 'utility', develop: 'developer', design: 'design',
  ideas: 'utility', game: 'game', others: 'utility'
});
const WIDGET_ID = /^[a-f0-9]{24}$/;
export const isAvailableWidget = row => !!row && !retiredComponents.includes(row.component) && !hasExternalIframe(row);

// Legacy cover fields contain illustrations, not application previews.
export function previewMedia(row, icon = '') {
  const candidates = [row?.media, row?.screenshots, row?.preview].flatMap(value => Array.isArray(value) ? value : typeof value === 'string' ? [value] : []);
  return [...new Set(candidates.filter(value => {
    if (typeof value !== 'string' || !value.trim()) return false;
    const url = value.trim();
    if (url === icon || /\/(?:ddli\.cn|__ddli)\/app-(?:covers|icons)\//i.test(url)) return false;
    if (/^(?:javascript|data|blob):/i.test(url) || /(?:youtube\.com|youtu\.be)/i.test(url) || /\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(url)) return false;
    return /^(?:https?:\/\/|\/(?!\/))/i.test(url);
  }).map(value => value.trim()))];
}
export const previewCover = (row, icon = '') => previewMedia(row, icon)[0] || '';
export function coverFor(row, icon = '', failedImages = {}) {
  const preview = previewCover(row, icon), generated = appCoverUrl(row?.component);
  return (preview && !failedImages[preview] && preview) || (generated && !failedImages[generated] && generated) || '';
}
export const coverGradient = color => color ? `linear-gradient(135deg, rgb(${color.join(',')}), rgb(${color.map(v => Math.round(v * .55)).join(',')}))` : 'linear-gradient(135deg, #b7bbc3, #777e89)';
export function pixelColor(pixels) {
  const buckets = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const key = rgb.map(v => v >> 5).join(',');
    const bucket = buckets.get(key) || { count: 0, sum: [0, 0, 0] };
    bucket.count++;
    rgb.forEach((v, n) => { bucket.sum[n] += v; });
    buckets.set(key, bucket);
  }
  const colorful = [...buckets.values()].filter(bucket => {
    const rgb = bucket.sum.map(v => v / bucket.count), max = Math.max(...rgb);
    return max > 60 && (max - Math.min(...rgb)) / max > .25;
  });
  let best;
  for (const bucket of colorful.length ? colorful : buckets.values()) if (!best || bucket.count > best.count) best = bucket;
  return best ? best.sum.map(v => Math.round(v / best.count)) : null;
}
const colorCache = new Map();
export function sampleIconColor(src) {
  if (!src || typeof window === 'undefined') return Promise.resolve(null);
  let url;
  try { url = new URL(src, window.location.href); } catch { return Promise.resolve(null); }
  if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol)) return Promise.resolve(null);
  if (!colorCache.has(url.href)) colorCache.set(url.href, new Promise(resolve => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const context = canvas.getContext('2d', {willReadFrequently: true});
        context.drawImage(image, 0, 0, 24, 24);
        resolve(pixelColor(context.getImageData(0, 0, 24, 24).data));
      } catch { resolve(null); }
    };
    image.onerror = () => resolve(null);
    image.src = url.href;
  }));
  return colorCache.get(url.href);
}
export function requestCoverColor(owner, icon) {
  if (!icon || Object.hasOwn(owner.coverColors, icon)) return;
  owner.coverColors[icon] = null;
  sampleIconColor(icon).then(color => { owner.coverColors[icon] = color; });
}
export const itemCoverGradient = (owner, icon) => {
  requestCoverColor(owner, icon);
  return coverGradient(owner.coverColors[icon]);
};
export const visibleCover = (item, failedImages) => item.source === 'public'
  ? (typeof item.cover === 'string' && item.cover && !failedImages?.[item.cover] ? item.cover : '')
  : coverFor(item.row, item.icon, failedImages);
// Platform catalogue rows are already the presentation model: no launch URL,
// legacy key or synthesised install target is added here.
export function publicItem(app, position = 0) {
  const tags = Array.isArray(app?.tags) ? app.tags.filter(tag => typeof tag === 'string' && tag) : [];
  const count = Math.max(0, Number(app?.ratingCount) || 0);
  const average = Number(app?.ratingAverage);
  return {
    key: app.appId, source: 'public', kind: app.kind, name: app.name,
    description: typeof app.description === 'string' ? app.description : '',
    summary: typeof app.summary === 'string' ? app.summary : '',
    tags, devices: Array.isArray(app.devices) ? app.devices : [],
    visibility: app.visibility, status: app.status,
    icon: typeof app.iconUrl === 'string' ? app.iconUrl : '',
    cover: typeof app.coverUrl === 'string' ? app.coverUrl : '',
    media: [], featured: false, app, row: null,
    rating: {count, average: Number.isFinite(average) ? average : 0},
    recency: -position
  };
}
export function buildPublicAppCenterItems(data) {
  const rows = Array.isArray(data?.items) ? data.items : [];
  return rows.filter(app => app && typeof app.appId === 'string' && app.appId && typeof app.name === 'string' && app.name)
    .map((app, position) => publicItem(app, position));
}
const detailMedia = row => [row?.media, row?.screenshots, row?.preview].flatMap(value => Array.isArray(value) ? value : typeof value === 'string' ? [value] : []).filter(value => typeof value === 'string' && value.trim() && !/\/(?:ddli\.cn|__ddli)\/app-(?:covers|icons)\//i.test(value));


export function nativeItem(row, position, base, total) {
  const tags = [...new Set((Array.isArray(row.categorys) ? row.categorys : []).map(tag => NATIVE_CATEGORY[tag]).filter(Boolean))];
  return {
    key: 'widget-' + row._id, kind: 'native', name: row.name, description: typeof row.description === 'string' ? row.description : '',
    tags: tags.length ? tags : ['utility'], icon: typeof row.src === 'string' ? row.src : '', cover: previewCover(row, row.src), media: detailMedia(row),
    featured: row.recommended === true, app: null, row,
    // The public list is already ordered newest-first by the administrator.
    recency: base + total - position
  };
}

export function buildAppCenterItems({ widgets = [] } = {}) {
  const rows = widgets.filter(row => isAvailableWidget(row) && typeof row === 'object' && WIDGET_ID.test(row._id || '') && typeof row.name === 'string' && row.name);
  return rows.map((row, position) => nativeItem(row, position, 0, rows.length));
}

export function itemStats(stats, key) {
  const value = stats?.items?.[key];
  return { adds: Number(value?.adds) || 0, count: Number(value?.ratingCount) || 0, average: Number(value?.ratingAverage) || 0 };
}

export function sortAppCenterItems(items, mode, stats) {
  const latest = (a, b) => b.recency - a.recency;
  let compare;
  if (mode === 'latest') compare = latest;
  else if (mode === 'hot') compare = (a, b) => itemStats(stats, b.key).adds - itemStats(stats, a.key).adds || latest(a, b);
  else throw new Error('APP_CENTER_SORT_INVALID');
  return [...items].sort(compare);
}

export function isItemInstalled(item, installedIds, installedComponents) {
  return item.kind === 'web' ? installedIds.has(item.key) : installedComponents.has(item.row?.component);
}
