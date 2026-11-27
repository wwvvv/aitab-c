import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from 'node:crypto';
import {createSessionTransaction} from './documents.mjs';
import {createAssets} from './assets.mjs';
import {createImgBed,imgbedConfig} from './imgbed.mjs';

const fail=(status,message)=>Object.assign(Error(message),{status});
const hardLimit=14680064;
const defaults=Object.freeze({enabled:false,origin:'',channel:'telegram',channelName:'',wallpaperChannelName:'',iconChannelName:'',componentChannelName:'',limitBytes:1073741824,maxFileBytes:10485760});
const fields=Object.keys(defaults);
const aad=Buffer.from('DTab/ImgBed/token/v1');
const publicSettings=row=>({revision:row?Number(row.revision):0,...defaults,...row?.config,tokenConfigured:Boolean(row?.token_ciphertext)});
function normalize(input){
 const value={};
 for(const field of fields)if(!Object.hasOwn(input,field))throw fail(400,'存储配置不完整');else value[field]=input[field];
 if(typeof value.enabled!=='boolean'||typeof value.origin!=='string')throw fail(400,'存储配置无效');
 value.origin=value.origin.trim().replace(/\/$/,'');
 if(value.origin){let url;try{url=new URL(value.origin);}catch{throw fail(400,'请填写有效的 HTTPS 图床地址');}if(url.protocol!=='https:'||url.origin!==value.origin||url.username||url.password)throw fail(400,'图床地址必须为不含路径和账号密码的 HTTPS 地址');}
 if(!['telegram','cfr2','s3','discord','huggingface','webdav'].includes(value.channel))throw fail(400,'存储渠道无效');
 for(const field of ['channelName','wallpaperChannelName','iconChannelName','componentChannelName']){if(typeof value[field]!=='string'||value[field].length>100||/[\x00-\x1f\x7f]/.test(value[field]))throw fail(400,'渠道名称无效');value[field]=value[field].trim();}
 if(!Number.isSafeInteger(value.limitBytes)||value.limitBytes<1||!Number.isSafeInteger(value.maxFileBytes)||value.maxFileBytes<1||value.maxFileBytes>hardLimit)throw fail(400,'容量限制无效');
 if(value.enabled&&!value.origin)throw fail(400,'启用前请填写图床地址');
 return value;
}
function gateway(config,token){
 return imgbedConfig({DDLI_LITE_IMGBED_ORIGIN:config.origin,DDLI_LITE_IMGBED_TOKEN:token,DDLI_LITE_IMGBED_CHANNEL:config.channel,
  DDLI_LITE_IMGBED_CHANNEL_NAME:config.channelName,DDLI_LITE_IMGBED_CHANNEL_NAME_WALLPAPER:config.wallpaperChannelName||config.channelName,
  DDLI_LITE_IMGBED_CHANNEL_NAME_ICON:config.iconChannelName||config.channelName,DDLI_LITE_IMGBED_CHANNEL_NAME_COMPONENT:config.componentChannelName||config.channelName,
  DDLI_LITE_IMGBED_LIMIT_BYTES:String(config.limitBytes),DDLI_LITE_IMGBED_MAX_FILE_BYTES:String(config.maxFileBytes)});
}
export function createAssetSettings({pool,secret}){
 if(typeof secret!=='string'||secret.length<32)throw Error('ASSET_SETTINGS_SECRET_REQUIRED');
 const key=Buffer.from(hkdfSync('sha256',secret,'DTab/asset-settings/v1','ImgBed credential encryption',32));
 const transaction=createSessionTransaction(pool);
 const authorize=async(db,owner)=>{if((await db.query('SELECT aitab_lite.lock_asset_administrator($1) AS allowed',[owner])).rows[0]?.allowed!==true)throw fail(403,'需要管理员权限');};
 const available=async db=>Boolean((await db.query("SELECT to_regclass('aitab_lite.asset_settings') IS NOT NULL AS installed")).rows[0]?.installed);
 const read=async db=>(await db.query('SELECT revision,config,token_ciphertext FROM aitab_lite.asset_settings WHERE singleton')).rows[0]||null;
 const seal=token=>{const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(aad);const bytes=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);return ['v1',nonce.toString('base64url'),cipher.getAuthTag().toString('base64url'),bytes.toString('base64url')].join('.');};
 const open=envelope=>{try{const parts=envelope.split('.');if(parts.length!==4||parts[0]!=='v1'||parts.slice(1).some(p=>!/^[A-Za-z0-9_-]+$/.test(p)))throw Error();const nonce=Buffer.from(parts[1],'base64url'),tag=Buffer.from(parts[2],'base64url');if(nonce.length!==12||tag.length!==16)throw Error();const decipher=createDecipheriv('aes-256-gcm',key,nonce);decipher.setAAD(aad);decipher.setAuthTag(tag);return Buffer.concat([decipher.update(Buffer.from(parts[3],'base64url')),decipher.final()]).toString('utf8');}catch{throw fail(503,'存储凭据不可用，请管理员重新设置 Token');}};
 return Object.freeze({
  get:token=>transaction(token,async(db,owner)=>{await authorize(db,owner);if(!await available(db))return publicSettings(null);return publicSettings(await read(db));}),
  save:(token,input)=>transaction(token,async(db,owner)=>{
   await authorize(db,owner);
   if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).some(k=>![...fields,'expectedRevision','token','clearToken'].includes(k))||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=Number.MAX_SAFE_INTEGER)throw fail(400,'存储配置无效');
   const config=normalize(input);
   if(input.token!==undefined&&(typeof input.token!=='string'||input.token.length>4096||/[\x00-\x20\x7f]/.test(input.token)))throw fail(400,'Token 格式无效');
   if(input.clearToken!==undefined&&typeof input.clearToken!=='boolean'||input.clearToken&&input.token)throw fail(400,'Token 操作无效');
   if(!await available(db))throw fail(503,'请先执行存储配置数据库迁移');
   await db.query('SELECT pg_advisory_xact_lock(1145326672)');
   const current=(await db.query('SELECT revision,config,token_ciphertext FROM aitab_lite.asset_settings WHERE singleton FOR UPDATE')).rows[0]||null;
   if(Number(current?.revision||0)!==input.expectedRevision)throw fail(409,'配置已变化，请刷新后重试');
   if(config.origin!==(current?.config?.origin||'')){
    const occupied=(await db.query("SELECT EXISTS(SELECT 1 FROM aitab_lite.assets WHERE status<>'deleted') OR EXISTS(SELECT 1 FROM aitab_lite.asset_uploads) AS occupied")).rows[0]?.occupied;
    if(occupied)throw fail(409,'存在素材或待清理上传，请先清理后再更换图床地址');
   }
   let encrypted=input.clearToken?'':current?.token_ciphertext||'';
   if(input.token)encrypted=seal(input.token);
   if(config.enabled){if(!encrypted)throw fail(400,'启用前请设置 Token');gateway(config,input.token||open(encrypted));}
   const revision=input.expectedRevision+1;
   const saved=(await db.query(`INSERT INTO aitab_lite.asset_settings(singleton,revision,config,token_ciphertext) VALUES(true,$1,$2::jsonb,$3)
    ON CONFLICT(singleton) DO UPDATE SET revision=EXCLUDED.revision,config=EXCLUDED.config,token_ciphertext=EXCLUDED.token_ciphertext,updated_at=now()
    WHERE aitab_lite.asset_settings.revision=$4 RETURNING revision,config,token_ciphertext`,[revision,JSON.stringify(config),encrypted,input.expectedRevision])).rows[0];
   if(!saved)throw fail(409,'配置已变化，请刷新后重试');
   return publicSettings(saved);
  }),
  resolve:token=>transaction(token,async db=>{
   if(!await available(db))return null;
   const row=await read(db);if(!row?.config?.enabled)return null;
   let config;try{config=normalize(row.config);}catch{throw fail(503,'存储配置不可用，请管理员重新保存');}
   if(!row.token_ciphertext)throw fail(503,'存储凭据未配置');
   return {...gateway(config,open(row.token_ciphertext)),managed:true,settingsRevision:Number(row.revision)};
  }),
  async limits(db){if(!await available(db))return null;const row=await read(db);return row?{limitBytes:row.config.limitBytes,maxFileBytes:row.config.maxFileBytes}:null;},
 });
}

// A request keeps one channel/credential snapshot; a later request sees saved settings.
export function createConfiguredAssets({pool,settings}){
 const methods=['list','adminList','upload','favorite','remove','remoteList','uploads','cleanup'];
 return Object.freeze(Object.fromEntries([['maxFileBytes',hardLimit],...methods.map(method=>[method,async(token,...args)=>{
  const config=await settings.resolve(token);
  const assets=createAssets({pool,imgbed:config?createImgBed(config):null,limits:config});
  return assets[method](token,...args);
 }])]));
}
