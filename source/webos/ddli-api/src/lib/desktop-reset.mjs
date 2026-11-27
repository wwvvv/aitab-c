// Private desktop-only reset. No schema migration, apps/session mutation or
// guessed lineage for documents written before template versioning.
const clone=v=>JSON.parse(JSON.stringify(v))
const error=(status,message)=>Object.assign(Error(message),{status})
const version=v=>typeof v==='string'&&/^[1-9]\d{0,17}$/.test(v)
export function desktopResetIntent(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='expectedRevision,kind,requestId,templateContentHash,templateVersion'||
  !Number.isSafeInteger(value.expectedRevision)||value.expectedRevision<0||value.expectedRevision===Number.MAX_SAFE_INTEGER||!['icon','base'].includes(value.kind)||
  typeof value.requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.requestId)||
  !version(value.templateVersion)||typeof value.templateContentHash!=='string'||!/^[a-f0-9]{64}$/.test(value.templateContentHash))throw error(400,'Invalid desktop reset intent')
 return {...value}
}
const receiptMatches=(r,i)=>r?.requestId===i.requestId&&r.kind===i.kind&&r.templateVersion===i.templateVersion&&r.templateContentHash===i.templateContentHash&&r.expectedRevision===i.expectedRevision
export function projectDesktopReset(before,template,intent){
 if(String(template.version)!==intent.templateVersion||template.contentHash!==intent.templateContentHash)throw error(409,'Confirmed template differs')
 const next=clone(before),stamp={status:'published',version:intent.templateVersion,contentHash:intent.templateContentHash},lineage={}
 for(const key of ['navConfig','baseConfig','unionConfig'])lineage[key]=clone(before.templateSections?.[key]||
  (version(before.templateVersion)&&/^[a-f0-9]{64}$/.test(before.templateContentHash)?{status:'published',version:before.templateVersion,contentHash:before.templateContentHash}:{status:'legacy-unversioned'}))
 for(const key of intent.kind==='icon'?['navConfig','unionConfig']:['baseConfig']){next[key]=clone(template[key]);lineage[key]=clone(stamp)}
 next.templateSections=lineage
 if(Object.values(lineage).every(s=>s.status==='published'&&s.version===stamp.version&&s.contentHash===stamp.contentHash)){
  next.templateVersion=stamp.version;next.templateContentHash=stamp.contentHash
 }else{delete next.templateVersion;delete next.templateContentHash}
 next.lastDesktopReset={schemaVersion:1,...intent}
 return next
}
export async function performDesktopReset({read,write,loadTemplate,valid},input){
 const intent=desktopResetIntent(input)
 const result=(row,replayed)=>({revision:row.revision,initialized:true,desktop:row.document,reset:{requestId:intent.requestId,replayed,superseded:row.revision!==intent.expectedRevision+1}})
 const known=row=>{
  if(row?.document?.lastDesktopReset?.requestId!==intent.requestId)return null
  if(!receiptMatches(row.document.lastDesktopReset,intent))throw error(409,'Reset request id changed')
  return result(row,true)
 }
 let row=await read(),replay=known(row);if(replay)return replay
 if((row?.revision||0)!==intent.expectedRevision)throw error(409,'Desktop revision changed')
 const template=await loadTemplate(intent.templateVersion)
 if(!row)row={revision:0,document:{schemaVersion:1,navConfig:template.navConfig,baseConfig:template.baseConfig,unionConfig:template.unionConfig,templateVersion:template.version,templateContentHash:template.contentHash,createdBy:'DDLI confirmed desktop template'}}
 const document=projectDesktopReset(row.document,template,intent);if(!valid(document))throw error(400,'Incompatible reset template')
 const revision=await write(intent.expectedRevision,document)
 if(revision===null){const latest=await read();replay=known(latest);if(replay)return replay;throw error(409,'Desktop revision changed')}
 return result({revision,document},false)
}
