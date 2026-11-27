export const APP_CENTER_STATS_PATHS=Object.freeze({catalog:'/dtab/app-center/catalog',stats:'/dtab/app-center/stats',adds:'/dtab/app-center/adds',rating:'/dtab/app-center/rating'});
const routes=Object.freeze({
 [APP_CENTER_STATS_PATHS.catalog]:Object.freeze({action:'catalog',methods:Object.freeze(['GET'])}),
 [APP_CENTER_STATS_PATHS.stats]:Object.freeze({action:'stats',methods:Object.freeze(['GET'])}),
 [APP_CENTER_STATS_PATHS.adds]:Object.freeze({action:'adds',methods:Object.freeze(['POST'])}),
 [APP_CENTER_STATS_PATHS.rating]:Object.freeze({action:'rating',methods:Object.freeze(['PUT','DELETE'])}),
});
export const appCenterFailure=(status,message)=>Object.assign(new Error(message),{status});
export function appCenterStatsRoute(path){return Object.hasOwn(routes,path)?routes[path]:null;}
export function appCenterKey(value){
 if(typeof value!=='string'||!/^(web|widget)-[a-f0-9]{24}$/.test(value))throw appCenterFailure(400,'应用编号无效');
 return {kind:value.startsWith('web-')?'web':'widget',key:value};
}
export function appCenterRating(value){
 if(!Number.isInteger(value)||value<1||value>5)throw appCenterFailure(400,'评分必须是 1 到 5 的整数');
 return value;
}
