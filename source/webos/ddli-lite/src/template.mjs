import { createHash } from 'node:crypto'
import { validDesktop } from '../../ddli-api/src/lib/contracts.mjs'
import {retireMiniGamesDesktop} from './app-center-games-cutover.mjs';
import {removeRetiredDesktop} from './retired-components.mjs';

export const templatePaths = new Set(['/catalog/desktop-template','/aitab/defaultNavConfig','/aitab/defaultBaseConfig','/aitab/defaultUnionConfig'])
// A saved default must be readable by the same template code used by guests,
// reset previews and new accounts. Share this predicate with the admin writer.
export function validTemplateDesktop(desktop) {
  return validDesktop(desktop) && (desktop.unionConfig === undefined || Array.isArray(desktop.unionConfig))
}
// An immutable release snapshot, not an editorial publishing backend. Versions
// change with content; unavailable historical versions return404, never today's
// defaults falsely labelled as the caller's old selection.
export function createTemplate(initialDesktop) {
  if (!validTemplateDesktop(initialDesktop))
    throw Error('Invalid native defaults')
  initialDesktop=removeRetiredDesktop(retireMiniGamesDesktop(initialDesktop))
  const snapshot=structuredClone({navConfig:initialDesktop.navConfig,baseConfig:initialDesktop.baseConfig,unionConfig:initialDesktop.unionConfig||[]})
  const contentHash=createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
  const version=(BigInt('0x'+contentHash.slice(0,14))+1n).toString()
  const value={...snapshot,version,contentHash}
  const desktop={...structuredClone(initialDesktop),unionConfig:snapshot.unionConfig,templateVersion:version,templateContentHash:contentHash}
  return {desktop, snapshot:()=>structuredClone(value),
    handle(request){
      const url=new URL(request.url),headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
      const send=(status,body)=>new Response(request.method==='HEAD'?null:JSON.stringify(body),{status,headers:{...headers,'Content-Type':'application/json'}})
      if(!templatePaths.has(url.pathname))return send(404,{code:404})
      if(!['GET','HEAD'].includes(request.method))return send(405,{code:405})
      const versions=url.searchParams.getAll('templateVersion')
      if(versions.length>1)return send(400,{code:400})
      if(versions.length===1&&versions[0]!==version)return send(404,{code:404,msg:'Template version not present in this release'})
      const key={'/aitab/defaultNavConfig':'navConfig','/aitab/defaultBaseConfig':'baseConfig','/aitab/defaultUnionConfig':'unionConfig'}[url.pathname]
      return send(200,{code:200,msg:'ok',templateVersion:version,data:key?value[key]:value})
    },
  }
}
