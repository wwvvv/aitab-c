type User={username:string|null;nickname:string;disabled:boolean};
export function filterUsers<T extends User>(rows:T[],keyword:string,status:string):T[]{
 const q=keyword.trim().toLowerCase();
 return rows.filter(row=>(status==='all'||row.disabled===(status==='disabled'))&&(!q||(row.username||'').toLowerCase().includes(q)||(row.nickname||'').toLowerCase().includes(q)));
}
