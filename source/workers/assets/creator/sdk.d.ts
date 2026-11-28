export {};
interface Failure {errMsg:string;errCode?:number|string}
interface Result {errMsg:string}
type Call<P,R extends Result> = {
  (options:P & ({success:(result:R)=>void}|{fail:(error:Failure)=>void}|{complete:(value:R|Failure)=>void}) & {success?:(result:R)=>void;fail?:(error:Failure)=>void;complete?:(value:R|Failure)=>void}):void;
  (...args:{} extends P ? [options?:P] : [options:P]):Promise<R>;
};
interface Rect {left:number;top:number;right:number;bottom:number;width:number;height:number}
interface WindowInfo {pixelRatio:number;screenWidth:number;screenHeight:number;windowWidth:number;windowHeight:number;statusBarHeight:number;screenTop:number;safeArea:Rect;gestureArea:Rect;menuButtons:{back:null;me:null;share:null;capsule:null}}
interface LaunchOptions {miniToolEnv:{buildVersion:number;windowInfo:WindowInfo}}
type Content=Record<string,unknown>;
type ItemStatus={id:string;status:'SUCCESS'|'FAILED'|'UNKNOWN'};
type Board=1|2|3|4|5;
type Period='all'|'month'|'week'|'day';
interface ModelOptions {messages:{role:'system'|'user'|'assistant';content:string}[];max_output_tokens?:number;temperature?:number}
interface Model {generateText:Call<ModelOptions,Result & {choices:{message:{role:string;content:string}}[];request_id:string}>}
interface AitabMiniTool {
  getLaunchOptions:Call<{},Result & LaunchOptions>;
  getWindowInfo:Call<{},Result & WindowInfo>;
  setStorage:Call<{key:string;data:string;encrypt?:boolean},Result>;
  getStorage:Call<{key:string;encrypt?:boolean},Result & {data:string}>;
  getStorageInfo:Call<{},Result & {keys:string[];usedBytes:number;limitBytes:number}>;
  removeStorage:Call<{key:string},Result>;
  clearStorage:Call<{},Result>;
  addCloudStorage?:Call<{collection:string;items:{content:Content}[]},Result & {data:ItemStatus[]}>;
  updateCloudStorage?:Call<{collection:string;items:{id:string;content:Content}[]},Result & {data:ItemStatus[]}>;
  queryCloudStorage?:Call<{collection?:string;ids?:string[];limit?:number;cursor?:string},Result & {items:{id:string;collection:string;content:Content}[];hasMore?:boolean;nextCursor?:string}>;
  removeCloudStorage?:Call<{collection:string;ids:string[]},Result & {data:ItemStatus[]}>;
  submitScore?:Call<{score:number;board?:Board},Result & {score:number}>;
  getRankList?:Call<{board?:Board;period?:Period},Result & {data:{rank:number;score:number;nickname:string|null}[]}>;
  getMyRank?:Call<{board?:Board;period?:Period},Result & {status:'EXACT'|'OVER_LIMIT'|'NO_SCORE'|'NOT_PARTICIPATING';rank:number|null;score:number|null}>;
  /** Future capability. Not provided in v3.0; no payment status is returned. */
  rewardAuthor?:Call<{}, {errMsg:'rewardAuthor:ok'}>;
  /** Future capability. 10001: invalid enabled. 10002: no active container. */
  setCloseRetentionEnabled?:Call<{enabled:boolean},{errMsg:'setCloseRetentionEnabled:ok'}>;
}
declare global {interface Window {aitab?:Readonly<{
  ready:Promise<{sdkVersion:number;appId:string;version:string;launchOptions:LaunchOptions;frameToken:string}>;
  launchOptions?:LaunchOptions;miniTool:Readonly<AitabMiniTool>;AI:Readonly<{createModel?:(name:string)=>Model}>;
}>}}
