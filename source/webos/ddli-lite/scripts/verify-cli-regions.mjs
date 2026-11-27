import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import assert from 'node:assert/strict'
// Inspect/exercise pure normalization functions, never execute CLI entry/deploy.
const file=process.argv[2]
const source=await readFile(file,'utf8')
const sha=createHash('sha256').update(source).digest('hex')
assert.equal(sha,'5425b9cfb3fe37f2989106fc049cf0962f1cff9af7262fe9a6e34d4328b7cfe7','CLI changed: review extraction before running')
const extract=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert.ok(start>=0&&end>start);return source.slice(start,end)}
let code=extract('function gT(','function ofe(')
for(const name of ['Xg','Oy','I2','y8e','pfe'])code+='\n'+source.match(new RegExp('function '+name+'\\([^]*?\\}'))[0]
code+='\nvar '+extract('cfe=[','g8e=!1,')+'g8e=false,Uq={conflict:"config_conflict",migrationRequired:"migration_required"},gs={invalid_type:"invalid_type",value_match:"value_match"};'
const ctx=vm.createContext({console:{warn(){}}});vm.runInContext(code,ctx,{timeout:1000})
const normalize=input=>JSON.parse(vm.runInContext('JSON.stringify(Hnr('+JSON.stringify(input)+',[]))',ctx,{timeout:1000}))
const [canonical,warnings]=normalize({cloudFunctions:{maxDuration:30,regions:{mainland:['ap-shanghai'],overseas:['ap-hongkong']}}})
assert.deepEqual(canonical,{maxDuration:30,regions:{mainland:['ap-shanghai'],overseas:['ap-hongkong']}});assert.deepEqual(warnings,[])
const [legacy,legacyWarnings]=normalize({cloudFunctions:{nodejs:{maxDuration:30},mainlandRegions:['ap-shanghai']}})
assert.equal(legacy.regions.mainland[0],'ap-shanghai');assert.ok(legacyWarnings.some(x=>x.code==='deprecated_config'))
assert.deepEqual(normalize({mainlandRegions:['ap-shanghai']})[0],{})
assert.ok(normalize({cloudFunctions:{regions:{mainland:['invalid']}}})[1].some(x=>x.code==='invalid_region'))
assert.ok(normalize({cloudFunctions:{regions:{mainland:['ap-shanghai']},mainlandRegions:['ap-beijing']}})[1].some(x=>x.code==='config_conflict'))
console.log(JSON.stringify({passed:true,cliVersion:'1.6.40',cliSHA256:sha,cases:5,canonical,topLevelRegionIgnored:true,legacyDeprecated:true,cloudDeployed:false},null,2))
