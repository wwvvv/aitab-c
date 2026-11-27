import {mkdir,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {cloudConfig} from './makers-region-config.mjs'
// This only prepares a new, separate local artifact. No deployment or secrets.
const [out,region]=process.argv.slice(2)
if(!out||!region||process.argv.length!==4)throw Error('OUTPUT_AND_MAINLAND_REGION_REQUIRED')
const functions=cloudConfig({mainlandRegion:region})
await mkdir(out,{recursive:false})
const put=async(name,data)=>{const file=path.join(out,name);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,data,{flag:'wx'})}
for(const name of ['scripts/cloud-egress-probe.mjs','scripts/remote-pg-check.mjs','src/config.mjs'])await put(name,await readFile(new URL('../'+name,import.meta.url)))
const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url))),lock=JSON.parse(await readFile(new URL('../package-lock.json',import.meta.url)))
pkg.engines={node:'>=20'};lock.packages[''].engines=pkg.engines;pkg.scripts={build:'node -e "console.log(\'Isolated probe source only\')"'}
await put('package.json',JSON.stringify(pkg,null,2));await put('package-lock.json',JSON.stringify(lock,null,2))
await put('cloud-functions/check.js',"export {onRequest} from '../scripts/cloud-egress-probe.mjs'\n")
await put('public/index.html','<!doctype html><title>DDLI diagnostic fixture</title>Private temporary diagnostic fixture. Disabled without explicit expiring credentials.')
await put('edgeone.json',JSON.stringify({nodeVersion:'22.11.0',installCommand:'npm ci --ignore-scripts --no-audit --no-fund',buildCommand:'npm run build',outputDirectory:'public',cloudFunctions:functions},null,2))
await put('assembly-manifest.json',JSON.stringify({localCheck:false,origin:'https://probe.example.invalid',purpose:'isolated temporary diagnostic',readyToDeploy:false,cloudDeployed:false}))
await put('NOT-DEPLOYABLE.txt','Requires separate authorization and target project selection. Never merge into main-site routes. No credentials included.\n')
console.log(JSON.stringify({prepared:true,cloudDeployed:false,readyToDeploy:false}))
