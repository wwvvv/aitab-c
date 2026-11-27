import assert from 'node:assert/strict'
import path from 'node:path'
export const nodeImage='node:24.19.0-bookworm-slim@sha256:a9f5f7c91a432850b2a8a7797adf5eadb6c733ceed61167806cee7ea7fbc29df'
export const defaultsSha='9327a9647c94058a812f8e7666900e254d18677509e9a8dfdafa4e9259cebcdd'
export const productionOrigin='http://127.0.0.1:18098'
export function cleanProductionStop(state,{cleanupFinished,elapsedMs}) {
  // Next16.4.2 deliberately exits143 after its SIGTERM cleanup, not0.
  return state?.Running===false&&state.ExitCode===143&&state.OOMKilled===false&&cleanupFinished===true&&Number.isFinite(elapsedMs)&&elapsedMs<20000
}
export function coreBuildSource(value) {
  if(typeof value!=='string'||value.includes('\\')||value.startsWith('/')||value.split('/').some(x=>['..','.git','.next','.cache','.artifacts','node_modules'].includes(x)||x.startsWith('.env')))return false
  return /^webos\/ddli-api\/(?:package(?:-lock)?\.json|next(?:-env\.d\.ts|\.config\.mjs)|deployment-profile\.mjs|tsconfig\.json|src\/.+\.(?:tsx?|mjs|css|json))$/.test(value)||
    /^webos\/ddli-core\/src\/[a-z-]+\.mjs$/.test(value)||['native-apps-contract.mjs','api-provider-router.mjs','provider-config-draft.mjs'].some(f=>value==='webos/itab-probe/'+f)
}
export function contained(root,target) {
  const relative=path.relative(path.resolve(root),path.resolve(target))
  assert.ok(relative&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative),'Artifact target must stay inside its exact workspace directory')
  return path.resolve(target)
}
export function productionEnvironment(env) {
  for(const key of ['DDLI_RC_RUNTIME_PASSWORD','PAYLOAD_SECRET','DDLI_CORE_PUBLISH_TOKEN','DDLI_CORE_MEMBERS_TOKEN','DDLI_NB_CATALOG_READER_PASSWORD','DDLI_NB_PROJECTION_WRITER_PASSWORD'])assert.ok(typeof env[key]==='string'&&env[key].length>=32,'Private runtime configuration missing')
  const url=new URL('postgresql://ddli_rc_runtime@ddli-nocobase-pg18-dev-postgres-1:5432/ddli_core_candidate');url.password=env.DDLI_RC_RUNTIME_PASSWORD
  return {NODE_ENV:'production',PORT:'3000',HOSTNAME:'0.0.0.0',NEXT_TELEMETRY_DISABLED:'1',PAYLOAD_TELEMETRY_DISABLED:'1',
    DATABASE_URL:url.href,PAYLOAD_SECRET:env.PAYLOAD_SECRET,DDLI_MANAGEMENT_MODE:'nocobase',DDLI_SCHEMA_PUSH:'false',
    DDLI_CORE_PUBLISH_TOKEN:env.DDLI_CORE_PUBLISH_TOKEN,DDLI_CORE_MEMBERS_TOKEN:env.DDLI_CORE_MEMBERS_TOKEN,
    DDLI_NB_CATALOG_READER_PASSWORD:env.DDLI_NB_CATALOG_READER_PASSWORD,DDLI_NB_PROJECTION_WRITER_PASSWORD:env.DDLI_NB_PROJECTION_WRITER_PASSWORD,
    DDLI_MEMBER_PROJECTION_COLLECTION:'ddliMemberProjectionPg18',DDLI_NB_ORIGIN:'http://admin',
    DDLI_PUBLIC_ORIGIN:productionOrigin,DDLI_ADMIN_ORIGIN:productionOrigin,DDLI_INTERNAL_ORIGIN:'http://127.0.0.1:3000',DDLI_NATIVE_DEFAULTS:'/app/defaults/native-defaults.json'}
}
