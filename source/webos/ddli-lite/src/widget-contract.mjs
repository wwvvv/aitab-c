export const widgetCategories=['efficiency','tool','develop','design','ideas','game','others'];
const fail=()=>Object.assign(Error('Widget request rejected'),{status:400});
export function parseWidgetQuery(params=new URLSearchParams(),admin=false){
 const category=params.get('category')||'',q=(params.get(admin?'q':'name')||'').trim(),status=params.get('status')||'all',recommended=params.get('recommended')||'all';
 const page=Number(params.get('page')||1),size=Number(params.get(admin?'pageSize':'size')||(admin?20:12)),sortKey=params.get('sortKey')||'';
 if(!['','widget','discovery',...widgetCategories].includes(category)||q.length>120||!['all','published','unpublished'].includes(status)||!['all','yes','no'].includes(recommended)||!Number.isSafeInteger(page)||page<1||page>10000||!Number.isSafeInteger(size)||size<1||size>(admin?100:50)||!['','updateTime','downloadCount'].includes(sortKey))throw fail();
 return {category:['widget','discovery'].includes(category)?'':category,q,status,recommended,page,size,sortKey};
}
export function parseWidget(input){
 const fields=['name','description','icon','categories','sortOrder','published','recommended'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!fields.includes(k)))throw fail();
 const text=(key,max)=>{const v=input[key];if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw fail();return v.trim();};
 const name=text('name',160),description=text('description',2000),icon=text('icon',2048);
 if(!name)throw fail();if(icon&&!/^\/(?!\/)[^\\\x00-\x20\x7f]*$/.test(icon))try{const u=new URL(icon);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();}catch{throw fail();}
 if(!Array.isArray(input.categories)||input.categories.length>7||new Set(input.categories).size!==input.categories.length||input.categories.some(c=>!widgetCategories.includes(c))||!Number.isInteger(input.sortOrder)||input.sortOrder<0||input.sortOrder>1000000||typeof input.published!=='boolean'||typeof input.recommended!=='boolean')throw fail();
 return {name,description,icon,categories:[...input.categories],sortOrder:input.sortOrder,published:input.published,recommended:input.recommended};
}
