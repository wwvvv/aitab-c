// Disposable local fixture only; never pulls images or accesses reader-preview.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import pg from '../source/webos/ddli-lite/node_modules/pg/lib/index.js';
import {migrateDatabase,loadDatabaseMigrations} from '../source/webos/ddli-lite/src/cloud-database.mjs';
import {retireMiniGamesDesktop} from '../source/webos/ddli-lite/src/app-center-games-cutover.mjs';
import {cutoverMiniGames} from './mini-games-cutover.mjs';

const name='ddlitab-mini-games-test-'+randomBytes(8).toString('hex');
const password=randomBytes(32).toString('hex');
const database='ddli_lite_fixture',ownerRole='ddli_games_owner',runtimeRole='ddli_games_runtime';
const report={at:new Date().toISOString(),isolated:true,passed:false};
function docker(args,env=process.env) {
 const result=spawnSync('docker',args,{env,encoding:'utf8',timeout:60000,windowsHide:true});
 if(result.status!==0) throw Error('Docker operation failed: '+args[0]);
 return result.stdout.trim();
}
function check(condition,message) {if(!condition) throw Error(message);}
let created=false,admin;
try {
 docker(['run','--pull=never','-d','--name',name,'--label','io.ddli.scope=mini-games-disposable-test','-p','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB='+database,'postgres:18.6-alpine'],{...process.env,POSTGRES_PASSWORD:password});
 created=true;
 const port=docker(['port',name,'5432/tcp']).match(/^127\.0\.0\.1:(\d+)$/)?.[1];
 check(port,'Expected loopback port');
 admin=new pg.Pool({connectionString:`postgresql://postgres:${password}@127.0.0.1:${port}/${database}`,connectionTimeoutMillis:1000});
 let ready=false;
 for(let i=0;i<40;i++){try{await admin.query('SELECT 1');ready=true;break}catch{await new Promise(resolve=>setTimeout(resolve,500))}}
 check(ready,'Isolated PostgreSQL not ready');
 await admin.query(`CREATE ROLE ${ownerRole} NOLOGIN; CREATE ROLE ${runtimeRole} LOGIN PASSWORD '${password}'; ALTER DATABASE ${database} OWNER TO ${ownerRole}`);
 const migrations=await loadDatabaseMigrations();
 const options={pool:admin,database,ownerRole,runtimeRole,migrations};
 await migrateDatabase(options);
 // Rewind only this disposable fixture to v15. The executor intentionally
 // requires the full source bundle, so undo the later app-table seed as well.
 await admin.query('DROP TABLE aitab_lite.app_center_apps');
 await admin.query('DELETE FROM aitab_lite.schema_migrations WHERE version>=16');
 await admin.query("INSERT INTO aitab_lite.public_widgets(id,original,name,sort_order,published,recommended,review_note) VALUES ('games',$1,'Games',1,true,true,'old'),('clock',$2,'Clock',2,true,true,'keep')",[JSON.stringify({component:'games',metadata:'keep'}),JSON.stringify({component:'clock'})]);
 await admin.query("INSERT INTO aitab_lite.members(id) VALUES ('fixture-a'),('fixture-b')");
 const desktop={schemaVersion:1,navConfig:[{id:'group-id',name:'Group',children:[
  {id:'game-id',type:'component',component:'games',size:'2x2',pos:{x:1,y:2}},
  {id:'known-id',type:'component',component:'games',size:'2x2',link:'https://widget.itab.link/games/2048/'},
  {id:'personal-id',type:'component',component:'games',size:'2x2',link:'https://example.org/personal-game'},
  {id:'clock-id',type:'component',component:'clock',size:'2x2',pos:{x:3,y:4},custom:'keep'}
 ]}],baseConfig:{keep:'value'},unionConfig:[]};
 const clean={schemaVersion:1,navConfig:[{id:'clean-group',name:'Clean',children:[{id:'other',type:'component',component:'clock',size:'2x2'}]}],baseConfig:{},unionConfig:[]};
 const apps={other:'untouched'};
 await admin.query("INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES ('fixture-a','desktop',3,$1),('fixture-a','apps',4,$2),('fixture-b','desktop',5,$3)",[JSON.stringify(desktop),JSON.stringify(apps),JSON.stringify(clean)]);
 await admin.query('UPDATE aitab_lite.site_settings SET default_desktop=$1::jsonb,revision=7 WHERE singleton',[JSON.stringify(desktop)]);
 const first=await migrateDatabase(options),replay=await migrateDatabase(options);
 check(isDeepStrictEqual(first.applied,migrations.filter(item=>item.version>=16).map(item=>item.version)) && replay.applied.length===0,'Migration replay failed');
 const widgets=(await admin.query("SELECT id,original,published,recommended,review_note FROM aitab_lite.public_widgets WHERE id IN ('games','clock') ORDER BY id")).rows;
 check(widgets.length===2 && widgets[1].id==='games' && isDeepStrictEqual(widgets[1].original,{component:'games',metadata:'keep'}) && !widgets[1].published && !widgets[1].recommended && widgets[1].review_note.includes('应用中心'),'Widget retirement failed');
 check(widgets[0].id==='clock' && widgets[0].published && widgets[0].recommended && widgets[0].review_note==='keep','Other widget changed');
 const converted=await cutoverMiniGames(admin,retireMiniGamesDesktop);
 check(converted.converted.desktops===1 && converted.converted.templates===1,'Cutover count failed');
 const documents=(await admin.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
 const changed=documents.find(row=>row.owner_id==='fixture-a'&&row.kind==='desktop');
 const untouched=documents.find(row=>row.owner_id==='fixture-b'&&row.kind==='desktop');
 const other=documents.find(row=>row.kind==='apps');
 const children=changed?.document.navConfig[0].children,originalChildren=desktop.navConfig[0].children;
 check(changed?.revision==='4' && children[0].component==='appcenter' && children[0].id==='game-id' && isDeepStrictEqual(children[0].pos,originalChildren[0].pos) && children[0].size==='2x2' && isDeepStrictEqual(children[3],originalChildren[3]),'Desktop conversion failed');
 check(children[1].component==='appcenterapp' && children[1].config?.appId && children[2].type==='icon' && children[2].url===originalChildren[2].link,'Linked games conversion failed');
 check(untouched?.revision==='5' && isDeepStrictEqual(untouched.document,clean) && other?.revision==='4' && isDeepStrictEqual(other.document,apps),'Other documents changed');
 const settings=(await admin.query('SELECT default_desktop,revision FROM aitab_lite.site_settings WHERE singleton')).rows[0];
 check(settings.revision==='8' && isDeepStrictEqual(settings.default_desktop,changed.document),'Template conversion failed');
 const again=await cutoverMiniGames(admin,retireMiniGamesDesktop);
 check(again.converted.desktops===0 && again.converted.templates===0 && isDeepStrictEqual(again.before,again.after),'Cutover replay failed');
 report.migrations=first.applied;report.replayApplied=replay.applied;report.converted=converted.converted;report.replayConverted=again.converted;report.passed=true;
} catch(error) {
 const allowed=['Expected loopback port','Isolated PostgreSQL not ready','Unexpected migration bundle','Migration replay failed','Widget retirement failed','Other widget changed','Cutover count failed','Desktop conversion failed','Linked games conversion failed','Other documents changed','Template conversion failed','Cutover replay failed'];
 report.error=allowed.includes(error.message) || error.message.startsWith('Docker operation failed:') ? error.message : 'Fixture database operation failed';
 console.error(String(error.message).replaceAll(password,'[REDACTED]'));
} finally {
 if(admin) await admin.end().catch(()=>{report.passed=false;report.error='Fixture connection cleanup failed'});
 if(created) {try{docker(['rm','-f',name]);report.containerRemoved=true}catch{report.passed=false;report.containerRemoved=false;report.error='Disposable container cleanup failed: '+name}}
 await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
 await writeFile(new URL('../artifacts/app-center-mini-games-postgres.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report));
 if(!report.passed) process.exitCode=1;
}
