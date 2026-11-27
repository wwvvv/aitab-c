import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { isBuiltin } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { publicSourcePins } from '../../ddli-makers/public-module.mjs'
import { nodeImage } from '../../ddli-runtime/production-core-policy.mjs'
import {readIconDelivery} from './icon-delivery.mjs'

const workspace = fileURLToPath(new URL('../../../', import.meta.url))
const lite = 'webos/ddli-lite/'
const engine = lite + 'tools/pdf-engine/'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const reject = code => { throw Error(code) }

// Canonical API-only closure. Never discover inputs from historical artifacts,
// walk source directories, or copy host node_modules. Review new imports explicitly.
export const apiSources = Object.freeze([
  ...['runtime', 'config', 'deployment-config', 'cloud-database', 'legacy-v2-schema', 'cloud-catalog', 'cloud-routes', 'admin-backups', 'auth', 'auth-handler', 'handler', 'documents', 'public', 'alcy-wallpapers',
    'template', 'site-template', 'site-settings', 'admin', 'admin-handler', 'websites', 'website-contract', 'wallpapers', 'wallpaper-contract', 'widgets', 'widget-contract', 'itab-icons', 'weather', 'degrade', 'native', 'api-server', 'service-auth', 'https-proxy',
    'component-transport', 'component-handler', 'pdf-worker', 'notes-v2', 'notes-v2-state',
    'sync', 'sync-handler', 'sync-protocol',
    'history', 'history-handler', 'history-protocol', 'history-notes', 'reader', 'reader-handler', 'reader-contract', 'ai-handler',
    'storage', 'storage-handler','imgbed','assets','assets-handler','asset-settings','asset-settings-handler',
    'app-center-stats','app-center-stats-contract','app-center-handler','app-center-catalog','app-center-games-cutover','retired-components','external-iframe-components','app-icons','app-cover-art','applications','application-contract','app-center-listing',
    'notes-v2-protocol', 'notes-v2-page', 'notes-v2-merge', 'notes-v2-handler'].map(n => lite + 'src/' + n + '.mjs'),
  ...['native.mjs', 'handler.mjs', 'provenance.json',
    ...Object.keys(publicSourcePins).filter(n => n !== 'bridge.mjs')].map(n => lite + 'src/public-native/' + n),
  ...['databaseLifecycle.js', 'LICENSE', 'provenance.json'].map(n => lite + 'vendor/dalios/' + n),
  'webos/ddli-api/src/lib/contracts.mjs', 'webos/ddli-api/src/lib/desktop-reset.mjs',
  'webos/itab-probe/native-apps-contract.mjs', 'webos/ddli-makers/native-response.mjs',
  ...['serve-vps-api.mjs','check-remote-pg.mjs','remote-pg-check.mjs'].map(n=>lite+'scripts/'+n), 'webos/itab-probe/native-defaults.json',
  lite + 'schema.sql',
  ...['003-admin.sql','004-notes-v2.sql','005-history.sql','006-public-websites.sql','007-website-categories.sql','008-site-basics.sql','009-public-wallpapers.sql','010-public-widgets.sql','011-reader.sql','012-native-app-policy.sql','013-ai-usage.sql','014-app-center.sql','015-app-center-stats.sql','016-retire-mini-games.sql','017-app-management.sql','018-assets.sql','019-gallery.sql','020-asset-settings.sql','021-sync.sql','022-billing.sql','023-retire-points.sql','024-app-center-acquisitions.sql'].map(n=>lite+'migrations/'+n),
  ...['api.config.example.json','makers.config.example.json','backup.config.example.json','ddli-api.service','ddli-backup.service','ddli-backup.timer','Caddyfile','provision-remote-pg18.sh'].map(n=>lite+'deploy/'+n),
  ...['engine.mjs', 'worker.mjs', 'ocr.mjs', 'ocr-models.mjs', 'package.json', 'package-lock.json', 'README.md'].map(n => engine + n),
])
export const apiProjectSources=Object.freeze(['tools/cloud-backup.mjs','tools/cloud-upstream-probe.mjs'])
const mappings = [...apiSources.map(name => [name, name]),
  [lite + 'package.json', 'package.json'], [lite + 'package-lock.json', 'package-lock.json'],
  [lite + 'deploy/Dockerfile.api', 'Dockerfile']]

async function source(root, relative) {
  if (!/^[A-Za-z0-9_./-]+$/.test(relative) || relative.split('/').some(s => !s || s.startsWith('.')))
    reject('SOURCE_PATH_INVALID')
  const file = path.resolve(root, relative)
  if (!file.startsWith(root + path.sep) || await fs.realpath(file) !== file || !(await fs.lstat(file)).isFile())
    reject('SOURCE_INDIRECT')
  return fs.readFile(file)
}

// Conservative literal-reference audit, not a bundler: static imports, re-exports,
// dynamic imports, require/resolve and Worker URL resources. Missing references
// fail instead of extending the allowlist or copying private files.
export function verifyApiClosure(content) {
  const packages = new Map(['package.json', engine + 'package.json'].map(name => {
    const pkg = JSON.parse(content.get(name))
    return [name, new Set(Object.keys(pkg.dependencies || {}))]
  }))
  for (const [name, bytes] of content) {
    if (!/\.(mjs|js)$/.test(name)) continue
    // Tokenize quoted strings/comments as indivisible tokens, so embedded native
    // browser patch text is not mistaken for executable API imports.
    const tokens = [...bytes.toString().matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|[^\s]/g)]
      .map(m => m[0]).filter(t => !t.startsWith('//') && !t.startsWith('/*'))
    const literal = token => token && /^['"]/.test(token) && !token.includes('\\') ? token.slice(1, -1) : null
    const check = (ref, resource = false) => {
      if (!ref) reject('NON_LITERAL_MODULE_REFERENCE')
      if (ref.startsWith('.')) {
        const resolved=path.posix.normalize(path.posix.join(path.posix.dirname(name),ref))
        const present=resource&&ref.endsWith('/')?[...content.keys()].some(key=>key.startsWith(resolved.replace(/\/$/,'')+'/')):content.has(resolved)
        if (!present)
          reject(resource ? 'WORKER_RESOURCE_NOT_INCLUDED' : 'RELATIVE_IMPORT_NOT_INCLUDED')
      } else if (!isBuiltin(ref)) {
        const pkg = ref.startsWith('@') ? ref.split('/').slice(0, 2).join('/') : ref.split('/')[0]
        if (!packages.get(name.startsWith(engine) ? engine + 'package.json' : 'package.json').has(pkg))
          reject('PACKAGE_IMPORT_NOT_DECLARED')
      }
    }
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]
      if (t === 'from' && literal(tokens[i + 1])) check(literal(tokens[i + 1]))
      if (t === 'import' && tokens[i + 1] !== '.') {
        if (tokens[i + 1] === '(') {
          if (![',', ')'].includes(tokens[i + 3])) reject('NON_LITERAL_MODULE_REFERENCE')
          check(literal(tokens[i + 2]))
        } else if (literal(tokens[i + 1])) check(literal(tokens[i + 1]))
      }
      if (t === 'require') {
        const start = tokens[i + 1] === '(' ? i + 2 :
          tokens[i + 1] === '.' && tokens[i + 2] === 'resolve' && tokens[i + 3] === '(' ? i + 4 : null
        if (start !== null) check(literal(tokens[start]))
      }
      if (t === 'new' && tokens[i + 1] === 'URL' && tokens[i + 2] === '(' &&
          tokens.slice(i + 5, i + 10).join('') === 'import.meta.url') {
        if (tokens[i + 4] !== ',') reject('NON_LITERAL_MODULE_REFERENCE')
        check(literal(tokens[i + 3]), true)
      }
    }
  }
}

function verifyContent(content) {
  verifyApiClosure(content)
  const docker = content.get('Dockerfile').toString()
  if (docker.match(/^FROM .+$/gm)?.join('\n') !== 'FROM ' + nodeImage) reject('NODE_IMAGE_POLICY_MISMATCH')
  const provenance = JSON.parse(content.get(lite + 'src/public-native/provenance.json'))
  if (JSON.stringify(provenance.pins) !== JSON.stringify(publicSourcePins)) reject('PUBLIC_PROVENANCE_CHANGED')
  for (const [name, digest] of Object.entries(publicSourcePins)) {
    if (name !== 'bridge.mjs' && sha(content.get(lite + 'src/public-native/' + name)) !== digest)
      reject('PUBLIC_SOURCE_PIN_CHANGED')
  }
  for (const prefix of ['', engine]) {
    const pkg = JSON.parse(content.get(prefix + 'package.json'))
    const lock = JSON.parse(content.get(prefix + 'package-lock.json'))
    if (JSON.stringify(pkg.dependencies) !== JSON.stringify(lock.packages?.['']?.dependencies))
      reject('PACKAGE_LOCK_MISMATCH')
  }
}

export async function assembleVpsApi({ output, sourceRoot = workspace, projectRoot=path.resolve(sourceRoot,'..'), iconDirectory } = {}) {
  if (!output) reject('FRESH_OUTPUT_REQUIRED')
  const root = await fs.realpath(sourceRoot), project=await fs.realpath(projectRoot), out = path.resolve(output)
  const content = new Map(), inputs = []
  for (const [from, to] of mappings) {
    const bytes = await source(root, from)
    content.set(to, bytes)
    inputs.push({ path: from, output: to, bytes: bytes.length, sha256: sha(bytes) })
  }
  for(const name of apiProjectSources){
    const bytes=await source(project,name);content.set(name,bytes)
    inputs.push({root:'project',path:name,output:name,bytes:bytes.length,sha256:sha(bytes)})
  }
  const pkg=JSON.parse(content.get('package.json'))
  pkg.scripts={start:'node webos/ddli-lite/scripts/serve-vps-api.mjs',database:'node tools/cloud-database.mjs',catalog:'node tools/cloud-catalog.mjs',backup:'node tools/cloud-backup.mjs','probe:upstreams':'node tools/cloud-upstream-probe.mjs --run'}
  content.set('package.json',Buffer.from(JSON.stringify(pkg,null,2)+'\n'))
  for(const name of ['database','catalog']){
    const cli=name==='database'?'runDatabaseCli':'runCatalogCli'
    content.set('tools/cloud-'+name+'.mjs',Buffer.from("import {"+cli+"} from '../webos/ddli-lite/src/cloud-"+name+".mjs'\nprocess.exitCode=await "+cli+"()\n"))
  }
  const icons=iconDirectory?await readIconDelivery(iconDirectory,'https://icons.example.invalid'):null
  if(icons){
    content.set('itab-icons/manifest.json',icons.manifestBytes)
    for(const [name,bytes]of icons.files)content.set('itab-icons/files/'+name,bytes)
  }
  // Keep Docker's COPY allowlist explicit while supporting icon-free API assemblies.
  const docker=content.get('Dockerfile').toString(),iconCopyMarker='# Optional icon mirror: expanded by assemble-vps-api.mjs.'
  if(docker.split(iconCopyMarker).length!==2)reject('DOCKER_ICON_TEMPLATE_INVALID')
  content.set('Dockerfile',Buffer.from(docker.replace(iconCopyMarker,icons?'COPY itab-icons ./itab-icons':'# Icon mirror omitted: no --icons supplied.')))
  verifyContent(content)
  await fs.mkdir(out, { recursive: false }) // Never overwrite existing output.
  const files = []
  for (const [relative, bytes] of content) {
    const file = path.join(out, relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, bytes, { flag: 'wx' })
    files.push({ path: relative, bytes: bytes.length, sha256: sha(bytes) })
  }
  // Exact in-memory snapshot; concurrent changes fail without a success manifest.
  for (const input of inputs) {
    if (sha(await source(input.root==='project'?project:root, input.path)) !== input.sha256) reject('SOURCE_CHANGED_DURING_ASSEMBLY')
  }
  const manifest = { schemaVersion: 1, kind: 'ddli-vps-api', nodeImage, inputs, files,
    generatedFiles:['package.json','Dockerfile','tools/cloud-database.mjs','tools/cloud-catalog.mjs'],
    icons:icons?{...icons.summary,directory:'itab-icons',configurationKey:'DDLI_ICON_DIRECTORY'}:null,
    relativeImportsVerified: true, secretsIncluded: false, readyToDeploy: false,
    cloudDeployed: false, databaseVerified: false, browserVerified: false }
  await fs.writeFile(path.join(out, 'assembly-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
  return { staged: true, secretsIncluded: false, cloudDeployed: false, files: files.length, directory: out }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args=process.argv.slice(2)
    if(args.length!==1&&(args.length!==3||args[1]!=='--icons'))reject('FRESH_OUTPUT_REQUIRED')
    console.log(JSON.stringify(await assembleVpsApi({output:args[0],iconDirectory:args[2]})))
  } catch (error) {
    console.error(JSON.stringify({ staged: false, reason: /^[A-Z_]+$/.test(error.message || '') ? error.message : 'ASSEMBLY_FAILED' }))
    process.exitCode = 1
  }
}
