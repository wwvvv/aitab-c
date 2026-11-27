import { deleteFile } from './functions/api/manage/delete/[[path]].js';
import { onRequest as renameFile } from './functions/api/manage/rename/[[path]].js';
import { addFileToIndex, removeFileFromIndex } from './functions/utils/indexManager.js';
import { cleanPersistedMetadata } from './functions/utils/metadata/metadataSecurity.js';

const providers = { telegram:'TelegramNew', discord:'Discord', huggingface:'HuggingFace', s3:'S3', webdav:'WebDAV', cfr2:'CloudflareR2' };
const validPath = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !value.startsWith('manage@') && !/[\x00-\x1f\x7f\\]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
const leaf = id => id.slice(id.lastIndexOf('/') + 1);
const parent = id => id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '';
const join = (dir, name) => dir ? `${dir}/${name}` : name;
const metadata = row => { try { const value = JSON.parse(row.metadata); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; } };
const tagsOf = meta => Array.isArray(meta.Tags) ? meta.Tags.filter(tag => typeof tag === 'string') : [];
const labelOf = label => label === 'adult' || label === 'teen' ? label : 'normal';
const blocked = (list, label) => list === 'Block' || (label === 'adult' && list !== 'White');
const columns = `id,file_name,file_type,file_size,timestamp,channel,channel_name,list_type,label,metadata`;
const safeMeta = `CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END`;
const tagsJson = `CASE WHEN json_type(${safeMeta}, '$.Tags') = 'array' THEN json_extract(${safeMeta}, '$.Tags') ELSE '[]' END`;
const directory = `trim(COALESCE(directory,''), '/')`;

function fileRow(row) {
  const meta = metadata(row), type = row.file_type || '', listType = row.list_type || 'None', label = labelOf(row.label);
  const size = meta.FileSizeBytes != null && meta.FileSizeBytes !== '' ? Number(meta.FileSizeBytes) : row.file_size == null || row.file_size === '' ? null : Math.round(Number(row.file_size) * 1024 * 1024);
  const time = row.timestamp == null || row.timestamp === '' ? null : Number(row.timestamp);
  return {id:row.id,path:row.id,name:row.file_name || leaf(row.id),size:Number.isFinite(size) ? size : null,type,channel:Object.keys(providers).find(key => providers[key] === row.channel) || '',channelName:row.channel_name || '',createdAt:Number.isFinite(time) ? time : null,previewable:/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i.test(type),tags:tagsOf(meta),listType,label,blocked:blocked(listType,label)};
}

export async function listFiles(url, env, bad) {
  const q = url.searchParams;
  const allowed = ['page','pageSize','search','dir','channel','channelName','fileType','listType','accessStatus','label','includeTags','excludeTags','recursive','sort','order'];
  for (const key of q.keys()) if (!allowed.includes(key) || q.getAll(key).length !== 1) bad();
  const integer = (key, fallback, max) => { const value = q.get(key); if (value === null) return fallback; if (!/^[1-9]\d*$/.test(value) || Number(value) > max) bad(); return Number(value); };
  const page = integer('page',1,1000000), pageSize = integer('pageSize',25,100);
  const dir = q.get('dir') || '', search = q.get('search') || '', channel = q.get('channel') || '', channelName = q.get('channelName') || '', type = q.get('fileType') || '', list = q.get('listType') || '', status = q.get('accessStatus') || '', label = q.get('label') || '', recursive = q.get('recursive') || 'false', sort = q.get('sort') || 'time', order = q.get('order') || 'desc';
  if ((dir && !validPath(dir)) || search.length > 256 || channelName.length > 100 || (channel && !providers[channel]) || !['','image','video','audio','other'].includes(type) || !['','White','Block','None'].includes(list) || !['','normal','blocked'].includes(status) || !['','normal','teen','adult'].includes(label) || !['true','false'].includes(recursive) || !['time','size','rawName','fileName'].includes(sort) || !['asc','desc'].includes(order)) bad();
  const where = [], args = [];
  if (dir) { where.push(`(${directory} = ? OR substr(${directory},1,length(?)) = ?)`); args.push(dir,dir+'/',dir+'/'); }
  if (search) { where.push("(instr(lower(id),lower(?)) > 0 OR instr(lower(COALESCE(file_name,'')),lower(?)) > 0)"); args.push(search,search); }
  if (channel) { where.push('channel = ?'); args.push(providers[channel]); }
  if (channelName) { where.push('channel_name = ?'); args.push(channelName); }
  if (type) { if (type === 'other') where.push("lower(COALESCE(file_type,'')) NOT LIKE 'image/%' AND lower(COALESCE(file_type,'')) NOT LIKE 'video/%' AND lower(COALESCE(file_type,'')) NOT LIKE 'audio/%'"); else { where.push('lower(COALESCE(file_type,\'\')) LIKE ?'); args.push(type+'/%'); } }
  if (list) { where.push("COALESCE(NULLIF(list_type,''),'None') = ?"); args.push(list); }
  const blockedSql = "(COALESCE(list_type,'') = 'Block' OR (COALESCE(label,'') = 'adult' AND COALESCE(list_type,'') != 'White'))";
  if (status) where.push(status === 'blocked' ? blockedSql : `NOT ${blockedSql}`);
  if (label) { if (label === 'normal') where.push("COALESCE(label,'') NOT IN ('teen','adult')"); else { where.push('label = ?'); args.push(label); } }
  for (const [key, negative] of [['includeTags',false],['excludeTags',true]]) {
    const value = q.get(key) || ''; const tags = value ? value.split(',') : [];
    if (tags.length > 20 || tags.some(tag => !tag.trim() || tag.length > 100)) bad();
    for (const tag of tags) { where.push(`${negative ? 'NOT ' : ''}EXISTS (SELECT 1 FROM json_each(${tagsJson}) WHERE lower(value) = lower(?))`); args.push(tag.trim()); }
  }
  const clause = where.length ? ' WHERE '+where.join(' AND ') : '';
  const prefixLength = dir ? Array.from(dir).length + 2 : 1;
  const rest = `substr(${directory},${prefixLength})`;
  const child = `CASE WHEN instr(${rest},'/') > 0 THEN substr(${rest},1,instr(${rest},'/')-1) ELSE ${rest} END`;
  const group = `SELECT ${child} AS name, COUNT(*) AS count FROM files${clause}${clause ? ' AND ' : ' WHERE '}${directory} != ? GROUP BY name`;
  const groupArgs = [...args,dir];
  const counts = await env.img_d1.prepare(`SELECT COUNT(*) AS count FROM files${clause}${clause ? ' AND ' : ' WHERE '}${recursive === 'true' ? '1=1' : `${directory} = ?`}`).bind(...args,...(recursive === 'true' ? [] : [dir])).first();
  const fileCount = Number(counts.count);
  const folders = recursive === 'true' ? 0 : Number((await env.img_d1.prepare(`SELECT COUNT(*) AS count FROM (${group})`).bind(...groupArgs).first()).count);
  const offset = (page-1)*pageSize;
  let directories = [];
  if (offset < folders) {
    const rows = await env.img_d1.prepare(`${group} ORDER BY name COLLATE NOCASE ASC,name ASC LIMIT ? OFFSET ?`).bind(...groupArgs,pageSize,offset).all();
    directories = rows.results.map(row => ({id:join(dir,row.name),path:join(dir,row.name),name:row.name,count:Number(row.count)}));
  }
  const fileLimit = pageSize-directories.length;
  let items = [];
  if (fileLimit > 0) {
    const sortColumn = {time:'timestamp',size:`COALESCE(CAST(json_extract(${safeMeta},'$.FileSizeBytes') AS REAL),CAST(file_size AS REAL)*1048576)`,rawName:'id',fileName:'file_name'}[sort];
    const rows = await env.img_d1.prepare(`SELECT ${columns} FROM files${clause}${clause ? ' AND ' : ' WHERE '}${recursive === 'true' ? '1=1' : `${directory} = ?`} ORDER BY ${sortColumn} ${order.toUpperCase()},id ASC LIMIT ? OFFSET ?`).bind(...args,...(recursive === 'true' ? [] : [dir]),fileLimit,Math.max(0,offset-folders)).all();
    items = rows.results.map(fileRow);
  }
  return {items,directories,total:fileCount+folders,page,pageSize,directory:dir,fileCount,folderCount:folders};
}

export async function listDirectories(env) {
  const rows = await env.img_d1.prepare(`SELECT DISTINCT ${directory} AS path FROM files WHERE ${directory} != ''`).bind().all();
  const dirs = new Set();
  for (const row of rows.results) { let path = row.path; while (path) { dirs.add(path); path = parent(path); } }
  return {directories:[...dirs].sort()};
}

function selection(body, bad) {
  const ids = body.ids === undefined ? [] : body.ids, folders = body.folders === undefined ? [] : body.folders;
  if (!Array.isArray(ids) || !Array.isArray(folders) || !ids.length && !folders.length || ids.length+folders.length > 50 || [...ids,...folders].some(id => !validPath(id)) || new Set([...ids,...folders]).size !== ids.length+folders.length) bad();
  if (folders.some((folder,i) => folders.some((other,j) => i !== j && folder.startsWith(other+'/'))) || ids.some(id => folders.some(folder => id.startsWith(folder+'/')))) bad();
  return {ids,folders};
}
async function* descendants(env, folder) {
  let cursor = folder+'/';
  while (true) {
    const rows = await env.img_d1.prepare('SELECT id FROM files WHERE substr(id,1,length(?)) = ? AND id >= ? ORDER BY id LIMIT 100').bind(folder+'/',folder+'/',cursor).all();
    if (!rows.results.length) break;
    for (const row of rows.results) yield row.id;
    cursor = rows.results.at(-1).id+'\0';
  }
}
async function exists(env,id) { return !!await env.img_d1.prepare('SELECT id FROM files WHERE id = ?').bind(id).first(); }
async function occupied(env,id) {
  if (await env.img_d1.prepare('SELECT id FROM files WHERE id = ? OR substr(id,1,length(?)) = ? LIMIT 1').bind(id,id+'/',id+'/').first()) return true;
  for (let dir = parent(id); dir; dir = parent(dir)) if (await exists(env,dir)) return true;
  return false;
}
async function ensureIndex(result) { if (!result || !result.success) throw Error('index update failed'); }

export async function removeFiles(request, env, origin, readBody, only, bad) {
  const body = await readBody(request); only(body,['ids','folders']);
  const {ids,folders} = selection(body,bad), deleted = [], failed = [], url = new URL(origin);
  async function remove(id) {
    try {
      if (!await exists(env,id)) { failed.push({id,message:'文件不存在'}); return; }
      if (!await deleteFile(env,id,`${origin}/file/${id.split('/').map(encodeURIComponent).join('/')}`,url)) throw Error();
      await ensureIndex(await removeFileFromIndex({env},id)); deleted.push(id);
    } catch { failed.push({id,message:'删除失败'}); }
  }
  for (const id of ids) await remove(id);
  for (const folder of folders) { let found = false; for await (const id of descendants(env,folder)) { found = true; await remove(id); } if (!found) failed.push({id:folder,message:'文件夹不存在'}); }
  return {deleted,failed};
}

export async function fileActions(request, env, origin, readBody, only, bad) {
  const body = await readBody(request);
  only(body,['action','ids','folders','name','dir','tags','tagAction','fileName','fileType','listType']);
  const {ids,folders} = selection(body,bad), action = body.action;
  if (!['rename','move','tags','metadata','listType'].includes(action)) bad();
  if (action === 'rename' && (ids.length+folders.length !== 1 || typeof body.name !== 'string' || !validPath(body.name) || body.name.includes('/') || !body.name.trim())) bad();
  if (action === 'move' && (typeof body.dir !== 'string' || body.dir && !validPath(body.dir))) bad();
  if (['tags','metadata','listType'].includes(action) && folders.length) bad();
  if (action === 'metadata' && (ids.length !== 1 || typeof body.fileName !== 'string' || !body.fileName.trim() || body.fileName.length > 255 || typeof body.fileType !== 'string' || body.fileType.length > 255 || /[\x00-\x1f\x7f]/.test(body.fileName+body.fileType))) bad();
  if (action === 'listType' && !['White','Block','None'].includes(body.listType)) bad();
  if (action === 'tags' && (!['set','add','remove'].includes(body.tagAction) || !Array.isArray(body.tags) || body.tags.length > 20 || body.tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 100 || /[\x00-\x1f\x7f,]/.test(tag)))) bad();
  const succeeded = [], failed = [];
  async function relocate(id,newId) {
    if (id === newId || !validPath(newId) || await occupied(env,newId)) throw Error('collision');
    const pending = [];
    const response = await renameFile({env,aitabExactPath:true,request:new Request(origin+'/api/manage/rename',{method:'POST',body:JSON.stringify({newFileId:newId})}),params:{path:id},waitUntil(promise) { pending.push(promise); }});
    const result = await response.json();
    const indexResults = await Promise.all(pending);
    if (!response.ok || !result.success || result.newFileId !== newId || indexResults.some(item => !item || !item.success)) throw Error('relocation failed');
  }
  async function modify(id,newId) {
    try {
      if (!await exists(env,id)) throw Error('missing');
      if (action === 'rename' || action === 'move') { await relocate(id,newId); succeeded.push({id,newId}); return; }
      const row = await env.img_d1.prepare('SELECT metadata FROM files WHERE id = ?').bind(id).first();
      const meta = metadata(row);
      if (action === 'tags') {
        const tags = [...new Set(body.tags.map(tag => tag.trim()))], previous = tagsOf(meta);
        meta.Tags = body.tagAction === 'set' ? tags : body.tagAction === 'add' ? [...new Set([...previous,...tags])] : previous.filter(tag => !tags.includes(tag));
      } else if (action === 'metadata') { meta.FileName = body.fileName; meta.FileType = body.fileType; }
      else meta.ListType = body.listType;
      const clean = cleanPersistedMetadata(meta);
      await env.img_d1.prepare('UPDATE files SET metadata = ?, file_name = CASE WHEN ? THEN ? ELSE file_name END, file_type = CASE WHEN ? THEN ? ELSE file_type END, list_type = CASE WHEN ? THEN ? ELSE list_type END, tags = ? WHERE id = ?').bind(JSON.stringify(clean),action === 'metadata' ? 1 : 0,clean.FileName || null,action === 'metadata' ? 1 : 0,clean.FileType || null,action === 'listType' ? 1 : 0,clean.ListType || null,JSON.stringify(tagsOf(clean)),id).run();
      await ensureIndex(await addFileToIndex({env},id,clean)); succeeded.push({id});
    } catch { failed.push({id,message:'操作失败'}); }
  }
  for (const id of ids) await modify(id,action === 'rename' ? join(parent(id),body.name) : action === 'move' ? join(body.dir,leaf(id)) : undefined);
  for (const folder of folders) {
    const destination = action === 'rename' ? join(parent(folder),body.name) : join(body.dir,leaf(folder));
    if (!validPath(destination) || destination === folder || destination.startsWith(folder+'/')) { failed.push({id:folder,message:'目标文件夹无效'}); continue; }
    let found = false, collision = await occupied(env,destination);
    for await (const id of descendants(env,folder)) { found = true; const target = destination+id.slice(folder.length); if (!validPath(target) || await occupied(env,target)) { collision = true; break; } }
    if (!found || collision) { failed.push({id:folder,message:found ? '目标已存在或名称无效' : '文件夹不存在'}); continue; }
    for await (const id of descendants(env,folder)) await modify(id,destination+id.slice(folder.length));
  }
  return {succeeded,failed};
}
