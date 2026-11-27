// Debounce each field separately; explicit checkpoints must observe save failures.
export function createSaveScheduler({save,setTimer=setTimeout,clearTimer=clearTimeout,onError=()=>{}}){
 const pending=new Map(),active=new Set(),errors=new Map(),attempts=new Map();
 function run(field,mode){
  const key=field||'*',attempt=(attempts.get(key)||0)+1;attempts.set(key,attempt);
  const job=Promise.resolve().then(()=>save(field,mode)).then(value=>{
   if(value?.ddliSaveFailed)throw value.error||Error('保存失败');
  }).then(()=>{
   if(attempts.get(key)===attempt)errors.delete(key);
  },error=>{
   if(attempts.get(key)===attempt)errors.set(key,error);
   onError(error);
  }).finally(()=>active.delete(job));
  active.add(job);return job;
 }
 return {
  schedule(field,immediate,mode){
   const key=field||'*',previous=pending.get(key);
   if(previous!==undefined){clearTimer(previous.timer);pending.delete(key);}
   if(immediate)return run(field,mode);
   const item={field,mode,timer:null};
   item.timer=setTimer(()=>{pending.delete(key);void run(field,mode);},500);
   pending.set(key,item);
  },
  async flush(){
   // Drain edits queued while an earlier request was in flight as well.
   while(pending.size||active.size){
    const batch=[...pending.values()];pending.clear();
    for(const item of batch){clearTimer(item.timer);run(item.field,item.mode);}
    await Promise.all([...active]);
   }
   if(errors.size)throw Object.assign(Error('保存未完成，不能继续重置；请保存成功后重试'),{cause:[...errors.values()][0]});
  },
  get pending(){return pending.size+active.size;},
  beforeUnload(event){if(pending.size||active.size){event.preventDefault();event.returnValue='';}},
 };
}
