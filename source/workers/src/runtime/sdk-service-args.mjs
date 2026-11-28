// Kept self-contained: the runtime Worker embeds this function in a classic script.
export const serviceArgsScript = `function runtimeServiceArgs(method, args) {
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const text=x=>typeof x==='string'&&x.length>0;
  const invalid=(code=10001)=>{throw {errMsg:method+':fail invalid parameter',errCode:code};};
  const fields=(a,allowed)=>{if(!object(a)||Object.keys(a).some(k=>!allowed.includes(k)))invalid();};
  const ids=v=>{if(!Array.isArray(v)||!v.length||v.some(x=>typeof x!=='string'||!/^[0-9a-f]{24}$/.test(x))||new Set(v).size!==v.length)invalid();if(v.length>100)invalid(1002);};
  switch(method){
    case 'addCloudStorage': case 'updateCloudStorage':{
      fields(args,['collection','items']);if(!text(args.collection)||!Array.isArray(args.items)||!args.items.length)invalid();if(args.items.length>100)invalid(1002);
      const update=method==='updateCloudStorage';for(const i of args.items){fields(i,update?['id','content']:['content']);if(!object(i.content))invalid();let json;try{json=JSON.stringify(i.content);}catch{invalid();}if(!json)invalid();if(new TextEncoder().encode(json).length>65536)invalid(1003);}
      if(update)ids(args.items.map(i=>i.id));break;
    }
    case 'queryCloudStorage':fields(args,['collection','ids','cursor','limit']);if(args.collection!==undefined&&!text(args.collection)||args.cursor!==undefined&&!text(args.cursor)||args.limit!==undefined&&(!Number.isInteger(args.limit)||args.limit<1))invalid();if(args.ids!==undefined){ids(args.ids);if(!text(args.collection)||args.limit!==undefined||args.cursor!==undefined)invalid();}break;
    case 'removeCloudStorage':fields(args,['collection','ids']);if(!text(args.collection))invalid();ids(args.ids);break;
    case 'submitScore':case 'getRankList':case 'getMyRank':{
      const submit=method==='submitScore';fields(args,submit?['board','score']:['board','period']);if(args.board!==undefined&&(!Number.isInteger(args.board)||args.board<1||args.board>5))invalid();
      if(submit){if(typeof args.score!=='number')invalid();if(!Number.isFinite(args.score)||Math.abs(args.score)>1000000)invalid(1004);}else if(args.period!==undefined&&!['all','week','month','day'].includes(args.period))invalid();break;
    }
    case 'generateText':{
      fields(args,['model','messages','max_output_tokens','temperature']);if(!text(args.model)||!Array.isArray(args.messages)||args.messages.length<1||args.messages.length>40)invalid();let count=0;for(const m of args.messages){fields(m,['role','content']);if(!['user','assistant','system'].includes(m.role)||typeof m.content!=='string')invalid();count+=m.content.length;}if(count>12000||args.temperature!==undefined&&(!Number.isFinite(args.temperature)||args.temperature<0||args.temperature>1.5))invalid();if(args.max_output_tokens!==undefined){if(!Number.isInteger(args.max_output_tokens)||args.max_output_tokens<1)invalid();return {...args,max_output_tokens:Math.min(args.max_output_tokens,2048)};}break;
    }
    default:invalid();
  }
  return args;
}`;
