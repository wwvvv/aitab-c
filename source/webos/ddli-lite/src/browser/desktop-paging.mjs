// Use the pinned native GridStore for packing, without changing saved positions.
export function paginateDesktopGroups(groups,columns,rows,Grid,sparse=false){
 const pages=[],layouts=new Map();
 for(const group of groups){
  const groupId=String(group.id),entries=new Map();let page=0,grid=new Grid(columns);
  for(const item of group.children||[]){
   const [height=1,width=1]=String(item.size||'1x1').split('x').map(Number);
   const w=Math.min(columns,sparse&&item.pos?.w||width),h=Math.min(rows,sparse&&item.pos?.h||height);
   let position=grid.findFitPosition(w,h);
   if(position.y+h-1>rows){page++;grid=new Grid(columns);position=grid.findFitPosition(w,h);}
   const entry={id:String(item.id),page,x:position.x,y:position.y,w,h};
   grid.add(entry);entries.set(entry.id,entry);
  }
  const count=page+1;
  layouts.set(groupId,{count,entries});
  for(let index=0;index<count;index++)pages.push({id:groupId+':'+index,groupId,page:index,count,name:group.name});
 }
 return {pages,layouts};
}
