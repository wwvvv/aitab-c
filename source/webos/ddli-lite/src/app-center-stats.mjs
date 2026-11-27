import {createSessionTransaction} from './documents.mjs';
import {appCenterKey,appCenterRating,appCenterFailure as fail} from './app-center-stats-contract.mjs';
import {localIframeSql} from './external-iframe-components.mjs';
import {retiredComponents} from './retired-components.mjs';
const unavailableComponents=retiredComponents;

const aggregate=`SELECT COALESCE(s.app_key,r.app_key) AS app_key, s.add_count, COALESCE(r.rating_count,0) AS rating_count,
 COALESCE(r.rating_average,0) AS rating_average FROM aitab_lite.app_center_stats s
 FULL JOIN (SELECT app_key,count(*) AS rating_count,avg(rating) AS rating_average
 FROM aitab_lite.app_center_ratings GROUP BY app_key) r ON r.app_key=s.app_key`;
const average=value=>Math.round(Number(value)*100)/100;
export function createAppCenterStats({pool}){
 const transaction=createSessionTransaction(pool);
 async function validate(db,value){
  const {kind,key}=appCenterKey(value);
  if(kind==='web')throw fail(404,'应用不存在');
  const row=(await db.query("SELECT name FROM aitab_lite.public_widgets WHERE id=$1 AND published AND "+localIframeSql+" AND (original->>'component' IS NULL OR NOT (original->>'component'=ANY($2::text[])))",[key.slice(7),unavailableComponents])).rows[0];
  if(!row)throw fail(404,'应用不存在');
  return {key,name:row.name};
 }
 async function items(db){
  const rows=(await db.query(aggregate)).rows;
  return Object.fromEntries(rows.map(row=>[row.app_key,{adds:Number(row.add_count||0),ratingCount:Number(row.rating_count),ratingAverage:average(row.rating_average)}]));
 }
 return {
  async summary(token){
   if(token){
    try{return await transaction(token,async(db,owner)=>({authenticated:true,items:await items(db),mine:Object.fromEntries((await db.query('SELECT app_key,rating FROM aitab_lite.app_center_ratings WHERE owner_id=$1',[owner])).rows.map(row=>[row.app_key,Number(row.rating)])),acquired:Object.fromEntries((await db.query('SELECT app_key,name FROM aitab_lite.app_center_acquisitions WHERE owner_id=$1',[owner])).rows.map(row=>[row.app_key,row.name]))}));}
    catch(error){if(error.status!==401)throw error;}
   }
   return {authenticated:false,items:await items(pool),mine:{},acquired:{}};
  },
  async addApp(value,token){
   async function increment(db,key){
    const row=(await db.query(`INSERT INTO aitab_lite.app_center_stats(app_key,add_count) VALUES($1,1)
     ON CONFLICT(app_key) DO UPDATE SET add_count=aitab_lite.app_center_stats.add_count+1 RETURNING add_count`,[key])).rows[0];
    return Number(row.add_count);
   }
   if(!token){
    const {key}=await validate(pool,value);
    return {key,adds:await increment(pool,key)};
   }
   return transaction(token,async(db,owner)=>{
    const {key,name}=await validate(db,value);
    const inserted=(await db.query(`INSERT INTO aitab_lite.app_center_acquisitions(owner_id,app_key,name)
     VALUES($1,$2,$3) ON CONFLICT(owner_id,app_key) DO NOTHING RETURNING name`,[owner,key,name])).rows[0];
    if(inserted)return {key,adds:await increment(db,key),acquired:{name:inserted.name}};
    const existing=(await db.query(`SELECT a.name,COALESCE(s.add_count,0) AS add_count
     FROM aitab_lite.app_center_acquisitions a LEFT JOIN aitab_lite.app_center_stats s ON s.app_key=a.app_key
     WHERE a.owner_id=$1 AND a.app_key=$2`,[owner,key])).rows[0];
    return {key,adds:Number(existing.add_count),acquired:{name:existing.name}};
   });
  },
  async rate(token,value,input){
   const parsed=appCenterKey(value),rating=appCenterRating(input);
   return transaction(token,async(db,owner)=>{
    const {key}=await validate(db,parsed.key);
    await db.query(`INSERT INTO aitab_lite.app_center_ratings(app_key,owner_id,rating) VALUES($1,$2,$3)
     ON CONFLICT(app_key,owner_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=now()`,[key,owner,rating]);
    const row=(await db.query('SELECT count(*) AS rating_count,avg(rating) AS rating_average FROM aitab_lite.app_center_ratings WHERE app_key=$1',[key])).rows[0];
    return {key,rating,ratingCount:Number(row.rating_count),ratingAverage:average(row.rating_average)};
   });
  },
  async removeRating(token,value){
   const {key}=appCenterKey(value);
   return transaction(token,async(db,owner)=>{
    await db.query('DELETE FROM aitab_lite.app_center_ratings WHERE app_key=$1 AND owner_id=$2',[key,owner]);
    const row=(await db.query('SELECT count(*) AS rating_count,avg(rating) AS rating_average FROM aitab_lite.app_center_ratings WHERE app_key=$1',[key])).rows[0];
    return {key,rating:null,ratingCount:Number(row.rating_count),ratingAverage:average(row.rating_average)};
   });
  },
 };
}
