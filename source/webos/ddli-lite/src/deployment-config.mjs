import path from 'node:path'
import {buildConfig,CONFIG_KEYS} from './config.mjs'

export const API_CONFIG_KEYS=Object.freeze([...CONFIG_KEYS,'DDLI_SERVICE_KEY','DDLI_API_ORIGIN','DDLI_API_PORT','DDLI_API_PROBE','DDLI_ICON_DIRECTORY','DDLI_BACKUP_SCHEDULED_DIRECTORY','DDLI_BACKUP_MANUAL_DIRECTORY'])
const fail=code=>{throw Object.assign(Error(code),{code})}
const directory=value=>{
 if(value===undefined)return null
 if(typeof value!=='string'||!path.isAbsolute(value)||value===path.parse(value).root||/[\u0000-\u001f\u007f]/.test(value))fail('API_DIRECTORY_INVALID')
 return path.resolve(value)
}
// Explicit file input only. Platform/database credentials never fall back to ambient variables.
export function buildApiDeploymentConfig(env){
 if(!env||typeof env!=='object'||Array.isArray(env)||Object.keys(env).some(key=>!API_CONFIG_KEYS.includes(key)))fail('API_CONFIG_INVALID')
 if(Object.values(env).some(value=>typeof value!=='string'))fail('API_CONFIG_INVALID')
 if(env.DDLI_LITE_MODE!=='api')fail('API_MODE_REQUIRED')
 const config=buildConfig(env)
 if(['postgres','root'].includes(config.poolOptions.user)||['ddli_lite_local','ddli_lite_fixture'].includes(config.poolOptions.database))fail('DEDICATED_RUNTIME_DATABASE_REQUIRED')
 if(!/^[a-f0-9]{64}$/.test(env.DDLI_SERVICE_KEY||''))fail('SERVICE_KEY_INVALID')
 const apiOrigin=env.DDLI_API_ORIGIN||'https://tabapi.ddli.cn'
 let url;try{url=new URL(apiOrigin)}catch{fail('API_ORIGIN_INVALID')}
 if(url.origin!==apiOrigin||url.protocol!=='https:'||url.username||url.password||url.origin===config.origin)fail('API_ORIGIN_INVALID')
 const portText=env.DDLI_API_PORT??'38283',port=Number(portText)
 if(!/^[1-9][0-9]{0,4}$/.test(portText)||port>65535)fail('API_PORT_INVALID')
 if(env.DDLI_API_PROBE!==undefined&&!['0','1'].includes(env.DDLI_API_PROBE))fail('API_PROBE_INVALID')
 const icons=directory(env.DDLI_ICON_DIRECTORY),scheduled=directory(env.DDLI_BACKUP_SCHEDULED_DIRECTORY),manual=directory(env.DDLI_BACKUP_MANUAL_DIRECTORY)
 if(Boolean(scheduled)!==Boolean(manual)||scheduled&&scheduled===manual)fail('API_BACKUP_DIRECTORIES_INVALID')
 return Object.freeze({config,apiOrigin,port,key:env.DDLI_SERVICE_KEY,probe:env.DDLI_API_PROBE==='1',icons,backupDirectories:scheduled?Object.freeze({scheduled,manual}):null})
}
