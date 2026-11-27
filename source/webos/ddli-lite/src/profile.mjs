const invalid=()=>Object.assign(new Error('Invalid profile'),{status:400});

export function profileUpdate(input){
 if(!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).length!==1)throw invalid();
 if(Object.hasOwn(input,'nickname')){
  const value=input.nickname;
  if(typeof value!=='string'||!value.trim()||[...value.trim()].length>40||/[\u0000-\u001f\u007f]/.test(value))throw invalid();
  return {nickname:value.trim()};
 }
 if(Object.hasOwn(input,'avatar')){
  const value=input.avatar;
  if(typeof value!=='string'||value.length>43714||!/^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw invalid();
  const bytes=Buffer.from(value.slice(22),'base64');
  if(bytes.length>32768||bytes.length<45||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('base64')!==value.slice(22))throw invalid();
  let offset=8,header=false,image=false,end=false;
  while(offset+12<=bytes.length){
   const length=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8),next=offset+12+length;
   if(next>bytes.length)throw invalid();
   if(offset===8){if(type!=='IHDR'||length!==13||!bytes.readUInt32BE(offset+8)||!bytes.readUInt32BE(offset+12))throw invalid();header=true;}
   else if(type==='IDAT')image=true;
   else if(type==='IEND'){if(length!==0||next!==bytes.length)throw invalid();end=true;break;}
   offset=next;
  }
  if(!header||!image||!end)throw invalid();
  return {avatar:value};
 }
 throw invalid();
}
