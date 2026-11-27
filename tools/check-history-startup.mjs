// Diagnostic only: validates the current project PG and reads schema metadata.
import {writeFile} from 'node:fs/promises';
import {inspectHistoryStartup} from './read-history-startup.mjs';
try{
 if(process.argv.length!==2)throw Object.assign(Error('HISTORY_ARGUMENT_INVALID'),{code:'HISTORY_ARGUMENT_INVALID'});
 const result=await inspectHistoryStartup();
 const report={checkedAt:new Date().toISOString(),passed:true,...result,
  scope:'Read-only PG resource/schema readiness only; no container start, browser check, Docker Desktop cold boot, or deployment.'};
 await writeFile(new URL('../artifacts/itab-2.3.31/history-startup-readonly.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:true,postgresVersion:result.database.postgresVersionNumber,
  schemaVersion:result.database.schemaVersion,readOnly:true,containersStarted:0}));
}catch(error){
 // Do not echo raw driver errors or connection strings.
 console.error('18149 启动前自检未通过：'+(String(error?.code||'').startsWith('HISTORY_')?error.code:'HISTORY_CHECK_FAILED'));
 process.exitCode=1;
}
