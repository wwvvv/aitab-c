// Pure per-note merge rules. The repository must call this while holding the
// owner's transaction lock, and commit changes plus the operation receipt atomically.
const sameContent=(a,b)=>a.title===b.title&&a.content===b.content&&a.fixed===b.fixed;
const ack=(item,note)=>({status:'ok',id:item.id,clientSeq:item.clientSeq,
  version:note.version,ct:note.ct,ut:note.ut,deleted:note.deleted});
export function mergeNote(current,item,{deviceId,now,newId,legacyDelete=false}) {
  const stamp = old => {
    const version=(old?.version||0)+1;
    if(!Number.isSafeInteger(version))throw Object.assign(Error('Note version exhausted'),{status:409});
    return {version,ut:now,deviceId,clientSeq:item.clientSeq};
  };
  const create=id=>({id,title:item.title,content:item.content,fixed:item.fixed,
    ct:item.ct||now,deleted:false,conflictOf:item.conflictOf,...stamp(null)});
  if(item.action==='delete') {
    // Tombstones remain in storage. Deleting an unknown ID is still recorded so
    // an offline device cannot later recreate it by replaying an old add.
    if(!current||current.deleted){
      const note=current||{id:item.id,title:'',content:'',fixed:false,ct:now,
        deleted:true,conflictOf:null,...stamp(null)};
      return {changes:current?[]:[note],result:ack(item,note)};
    }
    if(item.version!==current.version&&!legacyDelete)
      return {changes:[],result:{status:'conflict',id:item.id,clientSeq:item.clientSeq,note:current}};
    const note={...current,deleted:true,...stamp(current)};
    return {changes:[note],result:ack(item,note)};
  }
  if(!current&&item.action==='add'){
    const note=create(item.id);return {changes:[note],result:ack(item,note)};
  }
  // Two migration attempts containing the same legacy content do not multiply
  // notes. An add over a tombstone is a conflict, never a resurrection.
  if(current&&!current.deleted&&sameContent(current,item))
    return {changes:[],result:ack(item,current)};
  if(current&&!current.deleted&&item.action==='update'&&item.version===current.version){
    const note={...current,title:item.title,content:item.content,fixed:item.fixed,...stamp(current)};
    return {changes:[note],result:ack(item,note)};
  }
  // Preserve the winning server record AND the losing edit in a distinct note.
  // newId must be generated/checked by the repository, not supplied by the user.
  const replica={...create(newId()),title:item.title.startsWith('副本: ')?item.title:`副本: ${item.title}`,
    conflictOf:item.id};
  return {changes:[replica],result:{status:'conflict',id:item.id,clientSeq:item.clientSeq,
    ...(current?{note:current}:{}),replica}};
}
