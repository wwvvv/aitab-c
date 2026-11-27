// Boundary for the supplied iTab 2.3.31 sync/store protocol, not legacy apps JSON.
// Owner identity always comes from the authenticated transaction, never input.
const reject = () => { throw Object.assign(Error('Invalid notes sync request'), {status:400}); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
function keys(value, allowed) {
  if (!object(value) || Object.keys(value).some(key => !allowed.includes(key))) reject();
}
function identifier(value) {
  // Old notes can have numeric IDs. Native store compares IDs loosely; preserve
  // that identity on the server instead of creating a second note on migration.
  if (typeof value === 'number' && integer(value)) return String(value);
  if (typeof value !== 'string' || !value || value.length > 120 ||
      /[\x00-\x1f\x7f]/.test(value) || value === '__itabNotesMeta__' || value === '__aitabNotesMeta__') reject();
  return value;
}
export function parseNotesSync(input) {
  keys(input,['since','probe']);
  if (Object.hasOwn(input,'probe')) {
    if (input.probe !== true || Object.hasOwn(input,'since')) reject();
    return {probe:true};
  }
  if (!integer(input.since)) reject();
  return {since:input.since};
}
export function parseNotesPush(input) {
  keys(input,['deviceId','notes']);
  if (typeof input.deviceId !== 'string' || !input.deviceId || input.deviceId.length > 200 ||
      /[\x00-\x1f\x7f]/.test(input.deviceId) || !Array.isArray(input.notes) ||
      input.notes.length < 1 || input.notes.length > 30) reject();
  // Native chunks by JS character count. Bound actual transport bytes separately
  // so a legitimate CJK/emoji batch is not rejected using an ASCII-only budget.
  if (JSON.stringify(input.notes).length > 716800 ||
      Buffer.byteLength(JSON.stringify(input),'utf8') > 3000000) reject();
  const notes = input.notes.map(note => {
    keys(note,['action','id','title','content','fixed','ct','clientSeq','version','conflictOf']);
    if (!['add','update','delete'].includes(note.action) || !integer(note.version) ||
        !integer(note.clientSeq) || note.clientSeq < 1 ||
        (note.action === 'add' && note.version !== 0) ||
        (note.action === 'update' && note.version === 0)) reject();
    const result = {action:note.action,id:identifier(note.id),clientSeq:note.clientSeq,
      version:note.version,conflictOf:note.conflictOf == null ? null : identifier(note.conflictOf)};
    if (note.action === 'delete') {
      if (['title','content','fixed','ct'].some(key => Object.hasOwn(note,key))) reject();
      // Version zero is intentional: native migration can send add+delete in
      // one batch for a locally deleted legacy note. Never deduplicate the batch.
      return result;
    }
    if (typeof note.title !== 'string' || note.title.length > 12000 ||
        typeof note.content !== 'string' || typeof note.fixed !== 'boolean') reject();
    Object.assign(result,{title:note.title,content:note.content,fixed:note.fixed});
    if (note.action === 'add') {
      if (!integer(note.ct) || note.ct < 1) reject();
      result.ct=note.ct;
    } else if (Object.hasOwn(note,'ct')) reject();
    return result;
  });
  return {deviceId:input.deviceId,notes};
}
