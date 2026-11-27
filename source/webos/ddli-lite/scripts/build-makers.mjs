import { mkdir, readFile, writeFile, realpath } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// CLI 1.6.40 embeds build-process env in its cloud-function bundle. Never run
// it with inherited application credentials or the interactive shell env.
export function buildEnvironment({candidate,origin,node=process.execPath,systemRoot=process.env.SystemRoot||'C:\\Windows'}){
  const home=path.join(candidate,'.build-home'),temp=path.join(home,'temp')
  return {PAGES_SOURCE:'skills',PATH:path.dirname(node)+';'+path.join(systemRoot,'System32'),SystemRoot:systemRoot,
    ComSpec:path.join(systemRoot,'System32','cmd.exe'),TEMP:temp,TMP:temp,
    USERPROFILE:home,HOME:home,APPDATA:path.join(home,'AppData','Roaming'),LOCALAPPDATA:path.join(home,'AppData','Local'),
    npm_config_cache:path.join(home,'npm-cache'),DDLI_LITE_ORIGIN:origin,
    // Windows adds these when omitted. Supply inert/build-local values rather
    // than letting the CLI serialize interactive account metadata.
    HOMEDRIVE:path.parse(home).root.slice(0,2),HOMEPATH:home.slice(2),LOGONSERVER:'\\\\DDLI_BUILD',
    SYSTEMDRIVE:path.parse(systemRoot).root.slice(0,2),USERDOMAIN:'DDLI_BUILD',USERNAME:'builder',WINDIR:systemRoot}
}
export async function buildMakers(candidate,cli){
  candidate=await realpath(candidate);cli=await realpath(cli)
  const manifest=JSON.parse(await readFile(path.join(candidate,'assembly-manifest.json'),'utf8'))
  if(manifest.localCheck||!manifest.origin.startsWith('https://'))throw Error('HTTPS candidate required')
  const env=buildEnvironment({candidate,origin:manifest.origin})
  for(const key of ['TEMP','APPDATA','LOCALAPPDATA','npm_config_cache'])await mkdir(env[key],{recursive:true})
  const commands=[['makers','build','--mode','prod'],['makers','generate-routes']]
  for(const [i,args] of commands.entries()){
    const result=spawnSync(process.execPath,[cli,...args],{cwd:candidate,env,encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:4000000})
    await writeFile(path.join(candidate,`official-build-${i}.log`),(result.stdout||'')+(result.stderr||''))
    if(result.status!==0)throw Error('Sanitized official build failed; inspect bounded build log')
  }
  const result={officialBuild:true,routesGenerated:true,environmentKeys:Object.keys(env),runtimeCredentialsSupplied:false,
    origin:manifest.origin,cloudDeployed:false,platformRoutingVerified:false}
  await writeFile(path.join(candidate,'official-build-result.json'),JSON.stringify(result,null,2)+'\n')
  return result
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{if(process.argv.length!==6||process.argv[2]!=='--candidate'||process.argv[4]!=='--cli')throw Error('Arguments');console.log(JSON.stringify(await buildMakers(process.argv[3],process.argv[5])))}
  catch{console.error('Official sanitized build failed; no deployment performed');process.exitCode=1}
}
