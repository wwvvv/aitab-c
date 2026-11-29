import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import sharp from '../source/webos/ddli-lite/node_modules/sharp/lib/index.js';

// Standalone asset pass for the desktop package. This module is opt-in so source
// packages, other pages, and the runtime build remain untouched unless called.
const observed = new Set([
  '/aitab-assets/7c6a597b82c6d7448192abcebd9efdd1.png',
  '/aitab-assets/348787c1940a3d37a199b79cf3482e4d.png',
  '/aitab-assets/1f1ddde69fcf99054e28d3c46df3cbbc.png',
  '/aitab-assets/cc5cb5ca0e634535e9e973d79e1458e3.png',
  '/aitab-assets/c24aa1f3b9503650c08c49eac03a7a06.jpg',
  '/aitab-assets/4ea735c1cb6c2f6a1793365a80b5bd38.jpg',
]);

/**
 * Optimize only explicitly observed, immutable mirrored raster assets in a built
 * asset Map. HTML/JS/CSS references and MIME routing are deliberately unchanged;
 * deployments without negotiation support continue to serve original formats.
 */
export async function optimizeObservedDesktopMedia(assets) {
  if (!(assets instanceof Map)) throw new TypeError('assets must be a Map');
  const out = new Map(assets);
  const report = [];
  for (const [url, bytes] of assets) {
    if (!observed.has(url) || !/\.(?:png|jpe?g)$/i.test(url) || !Buffer.isBuffer(bytes)) continue;
    const image = sharp(bytes, {failOn: 'error', limitInputPixels: 25_000_000});
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > 25_000_000) continue;
    const encoder = metadata.hasAlpha ? image.webp({quality: 82, alphaQuality: 90, effort: 4}) : image.webp({quality: 84, effort: 4});
    const converted = await encoder.toBuffer();
    // Save only material wins; retain the original URL and content type otherwise.
    if (converted.length >= bytes.length * 0.92) continue;
    const ext = path.extname(url);
    const webpUrl = url.slice(0, -ext.length) + '.webp';
    if (assets.has(webpUrl)) continue;
    out.set(webpUrl, converted);
    report.push({source:url,output:webpUrl,width:metadata.width,height:metadata.height,alpha:Boolean(metadata.hasAlpha),bytesBefore:bytes.length,bytesAfter:converted.length});
  }
  return {assets:out, report};
}

/** Add non-blocking font rendering to the copied font stylesheet only. */
export function addFontDisplaySwap(css) {
  if (typeof css !== 'string') throw new TypeError('css must be a string');
  return css.replace(/@font-face\s*\{[^}]*\}/g, rule => /font-display\s*:/.test(rule) ? rule : rule.replace(/\}\s*$/, '    font-display: swap;\n}'));
}

/**
 * Apply the CSS-only font change to a separately assembled public asset map.
 * The original vendor CSS/font files are never modified.
 */
export function optimizeDesktopFontDelivery(assets, cssUrl='/webfont/index.css') {
  if (!(assets instanceof Map)) throw new TypeError('assets must be a Map');
  const css=assets.get(cssUrl);
  if (!css) return new Map(assets);
  const out=new Map(assets);
  out.set(cssUrl,Buffer.from(addFontDisplaySwap(Buffer.isBuffer(css)?css.toString('utf8'):String(css))));
  return out;
}

/** Standalone conversion helper for a reviewed file tree; writes only WebP wins. */
export async function convertObservedImages({inputDirectory,outputDirectory,files}) {
  if (!Array.isArray(files)) throw new TypeError('files must be an array');
  await mkdir(outputDirectory,{recursive:true});
  const results=[];
  for (const file of files) {
    if (typeof file!=='string'||path.isAbsolute(file)||file.split(/[\\/]/).some(part=>!part||part==='..')) throw new TypeError('invalid relative media path');
    const source=path.join(inputDirectory,file);
    const bytes=await readFile(source);
    const metadata=await sharp(bytes,{failOn:'error',limitInputPixels:25_000_000}).metadata();
    if (!metadata.width||!metadata.height||metadata.width*metadata.height>25_000_000) continue;
    const converted=await sharp(bytes).webp(metadata.hasAlpha?{quality:82,alphaQuality:90,effort:4}:{quality:84,effort:4}).toBuffer();
    const destination=path.join(outputDirectory,file.replace(/\.(?:png|jpe?g)$/i,'.webp'));
    if (converted.length>=bytes.length*0.92) continue;
    await mkdir(path.dirname(destination),{recursive:true});
    await writeFile(destination,converted,{flag:'wx'});
    results.push({file,output:path.relative(outputDirectory,destination),width:metadata.width,height:metadata.height,alpha:Boolean(metadata.hasAlpha),bytesBefore:bytes.length,bytesAfter:converted.length});
  }
  return results;
}
