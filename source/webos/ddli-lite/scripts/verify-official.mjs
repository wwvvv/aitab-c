import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { buildEnvironment } from './build-makers.mjs'
import { createPublic } from '../src/public.mjs'

const sha = value => createHash('sha256').update(value).digest('hex')
const fail = code => { throw Error(code) }
export async function verifyOfficial(candidate) {
  const directory = path.resolve(candidate)
  const manifest = JSON.parse(await readFile(path.join(directory, 'assembly-manifest.json'), 'utf8'))
  if (manifest.localCheck || !/^https:\/\//.test(manifest.origin)) fail('HTTPS_CANDIDATE_REQUIRED')
  // Reject hot-edited artifacts before checking the official output.
  for(const file of manifest.files){
    if(!file.path||path.isAbsolute(file.path)||file.path.split(/[\\/]/).some(part=>!part||part==='..'))fail('ASSEMBLY_PATH_INVALID')
    const bytes=await readFile(path.join(directory,file.path))
    if(bytes.length!==file.bytes||sha(bytes)!==file.sha256)fail('ASSEMBLY_BYTES_CHANGED')
  }
  const entry = path.join(directory, '.edgeone/cloud-functions/api-node/index.mjs')
  const source = await readFile(entry, 'utf8')
  const envLiteral = source.match(/\bvar env = \{([\s\S]*?)\n\};/)
  if (!envLiteral) fail('OFFICIAL_ENV_LITERAL_NOT_FOUND')
  const environmentKeys = [...envLiteral[1].matchAll(/^\s*"([^"\r\n]+)":/gm)].map(match => match[1]).sort()
  const expectedEnvironment = buildEnvironment({candidate:directory,origin:manifest.origin})
  if (environmentKeys.join(',') !== Object.keys(expectedEnvironment).sort().join(',')) fail('OFFICIAL_ENV_NOT_ALLOWLISTED')
  // Compare exact intended build-only values privately. Never print values from
  // the compiled bundle or inherit additional runtime configuration here.
  let compiledEnvironment
  try { compiledEnvironment = JSON.parse('{'+envLiteral[1]+'}') } catch { fail('OFFICIAL_ENV_NOT_JSON') }
  if (environmentKeys.some(key => compiledEnvironment[key] !== expectedEnvironment[key])) fail('OFFICIAL_ENV_VALUE_MISMATCH')
  if (!environmentKeys.includes('DDLI_LITE_ORIGIN')) fail('OFFICIAL_ORIGIN_MISSING')
  const routes = JSON.parse(await readFile(path.join(directory, '.edgeone/routes.json'), 'utf8'))
  if (!routes.conf?.rewrites?.some(rule => rule.source === '/__dtab_storage_boot.mjs' && rule.destination === '/native-boot')) fail('OFFICIAL_BOOT_REWRITE_MISSING')
  for (const pattern of ['^/native-boot$', '^/dtab/(.*)$', '^/__dtab_media/(.*)$']) {
    if (!routes.routes?.some(route => route.src === pattern && route['server-name'] === 'api-node')) fail('OFFICIAL_FUNCTION_ROUTE_MISSING')
  }
  const publicPaths=[...createPublic({origin:manifest.origin}).paths]
  for(const route of publicPaths){
    const pattern='^'+route.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$'
    if(!routes.routes?.some(item=>item.src===pattern&&item['server-name']==='api-node'))fail('PUBLIC_FUNCTION_ROUTE_MISSING')
  }
  let staticFilesVerified = 0
  for (const file of manifest.files.filter(file => file.path.startsWith('public/'))) {
    const relative = file.path.slice('public/'.length)
    if (!relative || relative.split(/[\\/]/).some(part => part === '..' || !part)) fail('STATIC_MANIFEST_PATH_INVALID')
    const bytes = await readFile(path.join(directory, '.edgeone/assets', relative))
    if (sha(bytes) !== file.sha256) fail('OFFICIAL_STATIC_BYTES_CHANGED')
    staticFilesVerified++
  }
  if (!staticFilesVerified) fail('OFFICIAL_STATIC_ASSETS_MISSING')
  const code = `
import {createHash} from 'node:crypto';
const {default:bundle}=await import('/candidate/webos/ddli-lite/generated/native.mjs');
const {server}=await import('/candidate/.edgeone/cloud-functions/api-node/index.mjs');
if(!server.listening)await new Promise(resolve=>server.once('listening',resolve));
const checks=[];
const hash=x=>createHash('sha256').update(x).digest('hex');
try{
  const cases=[
    ['/native-boot',200,bundle.desktopBoot],
    ['/native-boot?page=app',200,bundle.appBoot],
    ['/native-boot?page=invalid',400],
    ['/native-boot?page=app&page=app',400],
    // A configuration outage is NOT business acceptance. In this network-none,
    // credential-free verifier an unconfigured BFF must fail, not turn green.
    ['/dtab/auth/session',401],
    ['/catalog/desktop-template',200],
    ['/__dtab_media/disabled.wasm',503],
    ['/compat/status',200],
    ['/does-not-exist',404],
    // Direct function entry has no platform rewrite layer. This 404 is NOT a
    // claim that the deployed platform's rewrite/static precedence is correct.
    ['/__dtab_storage_boot.mjs',404],
  ];
  for(const [route,status,expected]of cases){
    const response=await fetch('http://127.0.0.1:9000'+route,{signal:AbortSignal.timeout(5000)});
    const body=await response.text();
    if(response.status!==status)throw Error('STATUS:'+route+':'+response.status);
    if(expected!==undefined&&hash(body)!==hash(expected))throw Error('BODY:'+route);
    if(status===503&&response.headers.get('cache-control')!=='no-store')throw Error('CACHE:'+route);
    checks.push({route,status:response.status,bodyBytes:Buffer.byteLength(body),bodySHA256:hash(body)});
  }
  const head=await fetch('http://127.0.0.1:9000/native-boot',{method:'HEAD',signal:AbortSignal.timeout(5000)});
  if(head.status!==200||(await head.text())!=='')throw Error('HEAD');
  checks.push({route:'/native-boot',method:'HEAD',status:head.status});
  console.log('OFFICIAL_VERIFY_RESULT='+JSON.stringify({passed:true,checks}));
}catch(error){console.log('OFFICIAL_VERIFY_RESULT='+JSON.stringify({passed:false,reason:error.message}));process.exitCode=1}
finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
`
  const name='ddli-lite-official-'+randomBytes(6).toString('hex')
  const result = spawnSync('docker', ['run','--rm','--name',name,'--label','io.ddli.scope=lite-official-check','--pull=never','--network','none','--read-only',
    '--user','node','--cap-drop','ALL','--security-opt','no-new-privileges:true',
    '--memory','384m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,nosuid,noexec,size=16m',
    '--mount',`type=bind,source=${directory},target=/candidate,readonly`,
    '--workdir','/candidate','node:20.20.2-bookworm-slim','node','--input-type=module','-e',code],
    {encoding:'utf8',timeout:45000,maxBuffer:2*1024*1024})
  // A killed Docker client may leave its own container running; bounded cleanup.
  const leftover=spawnSync('docker',['inspect','--format','{{index .Config.Labels "io.ddli.scope"}}',name],{encoding:'utf8',timeout:10000})
  let cleanupPassed=true
  if(leftover.status===0&&leftover.stdout.trim()==='lite-official-check'){
    cleanupPassed=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:10000}).status===0
  }
  const marker = result.stdout?.split(/\r?\n/).find(line => line.startsWith('OFFICIAL_VERIFY_RESULT='))
  let execution
  try { execution = marker ? JSON.parse(marker.slice('OFFICIAL_VERIFY_RESULT='.length)) : null } catch {}
  // Do not echo generated entry stderr or internal framework logs.
  if (!execution) execution = {passed:false,reason:'OFFICIAL_EXECUTION_FAILED'}
  const after = await readFile(entry, 'utf8')
  const report = { source: 'actual official generated api-node/index.mjs', entrySHA256:sha(source),
    entryUnchanged:sha(after)===sha(source), runtimeImage:'node:20.20.2-bookworm-slim', network:'none', cleanupPassed, databaseConnected:false,
    externalCredentialsUsed:false, publicRoutesVerified:execution.passed?1:0, publicRoutesDeclared:publicPaths.length, environmentKeys, staticFilesVerified, rewriteDeclared:true,
    platformPrecedenceVerified:false, cloudDeployed:false, ...execution }
  if (result.status !== 0 || !report.entryUnchanged || !cleanupPassed) report.passed = false
  await writeFile(path.join(directory,`official-runtime-result-${Date.now()}.json`),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  await writeFile(path.join(directory,'official-runtime-result.json'),JSON.stringify(report,null,2)+'\n')
  return report
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.length!==3)fail('CANDIDATE_DIRECTORY_REQUIRED')
    const report=await verifyOfficial(process.argv[2]);console.log(JSON.stringify(report));if(!report.passed)process.exitCode=1
  }catch(error){console.error(JSON.stringify({passed:false,reason:/^[A-Z_]+$/.test(error.message||'')?error.message:'OFFICIAL_VERIFY_FAILED'}));process.exitCode=1}
}
