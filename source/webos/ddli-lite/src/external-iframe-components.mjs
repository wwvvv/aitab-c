// These components load third-party applications in an iframe, not local native apps.
export const externalIframeComponents=Object.freeze([
 'imgCompress','timestamp','chinaedu','qwertyLearner','encryptionTools','colorAvatar',
 'relationship','webGradients','ip','uppercase','xiayigejiaqi','multiavatar',
]);
// Each approved entry binds one component to one exact HTTPS URL.
export const externalIframeAllowlist=Object.freeze([]);
const approvedEntries=externalIframeAllowlist.filter(({component,src})=>{
 if(typeof component!=='string'||typeof src!=='string'||!src.startsWith('https://')||/[\x00-\x20\x7f\\]/.test(src))return false;
 try{
  const url=new URL(src),host=url.hostname;
  const hostname=/^\[[0-9a-f:.]+\]$/i.test(host)||host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
  return url.protocol==='https:'&&!url.username&&!url.password&&hostname&&url.href===src;
 }catch{return false;}
});
export const frameSources=()=>[...new Set(approvedEntries.map(({src})=>new URL(src).origin))];
const localPath=/^\/(?!\/)[^\\\x00-\x20\x7f]*$/;
function safeLocalPath(src){
 if(!localPath.test(src))return false;
 const path=src.split(/[?#]/,1)[0];
 return !path.includes('%')&&!/(?:^|\/)\.{1,2}(?:\/|$)/.test(path)&&!/^\/(?:aitab-assets|bing-assets)(?:\/|$)/.test(path);
}
export function resolveAppFrame(component,src){
 if(typeof src!=='string')return null;
 if(safeLocalPath(src))return {kind:'local',src};
 if(!approvedEntries.some(entry=>entry.component===component&&entry.src===src))return null;
 return {kind:'external',src};
}
// Historical iframe components without a source cannot run as native apps.
export function hasExternalIframe(original){
 const src=original?.iframeSrc;
 // The upstream speedtest entry still says iframe, but its shipped implementation is native.
 if(src===undefined||src===null||src==='')return (original?.insetType==='iframe'&&original?.component!=='speedtest')||externalIframeComponents.includes(original?.component);
 return !resolveAppFrame(original?.component,src);
}
const sqlString=value=>"'"+value.replaceAll("'","''")+"'";
const approvedSql=approvedEntries.map(({component,src})=>"(jsonb_typeof(original->'component')='string' AND original->>'component'="+sqlString(component)+" AND original->>'iframeSrc'="+sqlString(src)+")").join(' OR ')||'FALSE';
const legacySql=externalIframeComponents.map(sqlString).join(',');
// Keep the SQL catalogue predicate equivalent to hasExternalIframe.
const pathSql="split_part(split_part(original->>'iframeSrc','?',1),'#',1)";
export const localIframeSql=`(CASE
 WHEN original->'iframeSrc' IS NULL OR original->'iframeSrc'='null'::jsonb OR original->'iframeSrc'='""'::jsonb
 THEN (COALESCE(original->>'insetType','')<>'iframe' OR original->>'component'='speedtest') AND COALESCE(original->>'component','') NOT IN (${legacySql})
 WHEN jsonb_typeof(original->'iframeSrc')<>'string' THEN FALSE
 ELSE ((left(original->>'iframeSrc',1)='/' AND left(original->>'iframeSrc',2)<>'//' AND position(chr(92) in original->>'iframeSrc')=0
 AND (original->>'iframeSrc') !~ ('[' || chr(1) || '-' || chr(32) || chr(127) || ']')
 AND position('%' in ${pathSql})=0 AND ${pathSql} !~ '(^|/)\\.{1,2}(/|$)' AND ${pathSql} !~ '^/(aitab-assets|bing-assets)(/|$)') OR (${approvedSql})) END)`;
