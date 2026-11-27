// Restore the latest upgraded production archive only into the labelled temporary clone.
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const options=['-o','BatchMode=yes','-o','ConnectTimeout=12','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no'];
const image='ddli-independent-api:upgrade-20261104080938428';
const tables=['administrators','documents','history_receipts','history_snapshots','login_buckets','members','notes_receipts','notes_state','notes_v2','public_wallpapers','public_websites','public_widgets','schema_migrations','schema_version','sessions','site_settings'];
const report={startedAt:new Date().toISOString(),passed:false,stage:'backup metadata',productionRestorePerformed:false};
function execute(shell,timeout=45000){
 const result=spawnSync('ssh.exe',[...options,'dalios-shanghai','bash','-s'],{input:shell,encoding:'utf8',timeout,maxBuffer:2*1024*1024});
 if(result.error||result.status!==0)throw Object.assign(Error('REMOTE_BACKUP_VERIFICATION_FAILED'),{code:result.error?.code||'REMOTE_STEP_FAILED',diagnostic:result.stderr});
 return result.stdout;
}
const dataSql="SELECT jsonb_build_object("+tables.map(table=>"'"+table+"',(SELECT jsonb_build_object('rows',count(*),'md5',md5(COALESCE(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY to_jsonb(t)::text COLLATE \"C\"),''))) FROM aitab_lite."+table+" t)").join(',')+")";
const aclSql="SELECT jsonb_build_object('databaseOwner',(SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()),'schemaOwner',(SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname='aitab_lite'),'tables',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='aitab_lite' AND c.relkind='r'),'columns',(SELECT jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,'acl',a.attacl::text) ORDER BY c.relname,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='aitab_lite' AND a.attnum>0 AND a.attacl IS NOT NULL),'runtimeDatabaseCreate',has_database_privilege('ddli_runtime',current_database(),'CREATE'),'runtimeSchemaCreate',has_schema_privilege('ddli_runtime','aitab_lite','CREATE'))";
function snapshot(container,port){
 const sql="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL TIME ZONE 'UTC';\n"+dataSql+";\n"+aclSql+";\nROLLBACK;";
 const output=execute("set -eu\ndocker exec -i "+container+" psql -X -q -A -t -p "+port+" -U ddli_admin -d ddli_lite_preview -v ON_ERROR_STOP=1 <<'DDLI_SNAPSHOT_SQL'\n"+sql+"\nDDLI_SNAPSHOT_SQL\n");
 const lines=output.trim().split(/\r?\n/).map(JSON.parse);return {data:lines[0],access:lines[1]};
}
try{
 report.backup=JSON.parse(execute("set -eu\ndocker run --rm -i --user 0 --network none --mount type=bind,src=/opt/ddli-api/backups/scheduled,dst=/backups,readonly --entrypoint node "+image+" --input-type=module <<'JS'\nimport fs from 'node:fs';import {createHash} from 'node:crypto';const name=fs.readdirSync('/backups').filter(n=>/^scheduled-[0-9TZ-]+\\.dump$/.test(n)).sort().at(-1);if(!name||name<'scheduled-20261104T084000Z-')throw Error('POST_UPGRADE_ARCHIVE_REQUIRED');const file='/backups/'+name,sha256=createHash('sha256').update(fs.readFileSync(file)).digest('hex');if(fs.readFileSync(file+'.sha256','utf8').trim().split(/\\s+/)[0]!==sha256)throw Error('ARCHIVE_DIGEST_MISMATCH');console.log(JSON.stringify({name,bytes:fs.statSync(file).size,sha256}));\nJS\n").trim());
 if(!/^scheduled-[0-9TZ-]+\.dump$/.test(report.backup.name))throw Error('ARCHIVE_NAME_INVALID');
 report.stage='source snapshot';report.source=snapshot('ddli-remote-pg18',15439);
 report.stage='isolated restore';
 execute("set -eu\ntest \"$(docker inspect --format '{{index .Config.Labels \"purpose\"}}' ddlitab-upgrade-clone-20261104)\" = 'controlled-upgrade-rehearsal'\ndocker stop --time 10 ddlitab-upgrade-api-rehearsal-20261104 >/dev/null\ndocker exec -i ddlitab-upgrade-clone-20261104 psql -X -q -A -t -p 15440 -U ddli_admin -d postgres -v ON_ERROR_STOP=1 <<'DDLI_RESTORE_SQL'\nALTER DATABASE ddli_lite_preview RENAME TO ddli_lite_upgrade_rehearsal_done_20261104;\nDDLI_RESTORE_SQL\ndocker exec -i ddlitab-upgrade-clone-20261104 pg_restore -U ddli_admin -p 15440 -d postgres --create --exit-on-error < '/opt/ddli-api/backups/scheduled/"+report.backup.name+"'\n",80000);
 report.stage='data and permission comparison';report.restored=snapshot('ddlitab-upgrade-clone-20261104',15440);report.sourceAfter=snapshot('ddli-remote-pg18',15439);
 report.sourceStable=JSON.stringify(report.source)===JSON.stringify(report.sourceAfter);
 report.dataEqual=JSON.stringify(report.source.data)===JSON.stringify(report.restored.data);
 report.accessEqual=JSON.stringify(report.source.access)===JSON.stringify(report.restored.access);
 report.tableCount=Object.keys(report.restored.data).length;
 report.rehearsalDatabasePreservedAs='ddli_lite_upgrade_rehearsal_done_20261104';
 report.passed=report.sourceStable&&report.dataEqual&&report.accessEqual&&report.tableCount===16;
 if(!report.passed)throw Object.assign(Error('BACKUP_RESTORE_MISMATCH'),{code:'BACKUP_RESTORE_MISMATCH'});
 report.stage='complete';
}catch(error){report.failure={stage:report.stage,code:error.code||'VERIFICATION_FAILED',diagnostic:error.diagnostic||error.message};process.exitCode=1;}
finally{
 report.finishedAt=new Date().toISOString();fs.writeFileSync('artifacts/old-api-post-upgrade-backup-restoration-20261104.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,backup:report.backup,tableCount:report.tableCount,dataEqual:report.dataEqual,accessEqual:report.accessEqual,sourceStable:report.sourceStable,rows:report.restored?Object.fromEntries(Object.entries(report.restored.data).map(([key,value])=>[key,value.rows])):undefined,failure:report.failure,productionRestorePerformed:false}));
}
