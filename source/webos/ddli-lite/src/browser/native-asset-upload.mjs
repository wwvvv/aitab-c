import {uploadPlatformFile} from './platform-files.mjs';

const types = new Set(['image/gif','image/jpeg','image/png','image/webp']);
const jpegAliases = new Set(['image/jfif','image/jpg','image/pjpeg','image/pjp']);

export async function ossUpload({file}, {fetchImpl} = {}) {
 const type = jpegAliases.has(file?.type) ? 'image/jpeg' : file?.type;
 if (!types.has(type)) throw Error('请选择 JPG、PNG、GIF 或 WebP 图片');
 if (!file.size || file.size > 20 * 1024 * 1024) throw Error('请选择 20 MiB 以内的非空图片');
 const image = type === file.type ? file : file.slice(0, file.size, type);
 const {fileId} = await uploadPlatformFile({file:image, appId:'desktop-images', referencePurpose:'asset', fetchImpl});
 return `/api/v1/files/${encodeURIComponent(fileId)}/content`;
}
