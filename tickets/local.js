// getAll() returns primary-key order. Retain past reservations so transfers
// never change other tickets or free a number for reuse.
function localNumbers(rows,save){
 const last=new Map();
 for(const row of rows){
  if(row.kind!=='ticket')continue;
  for(const [dept,n] of Object.entries(row.reserved||{}))last.set(dept,Math.max(last.get(dept)||0,n))
 }
 function assign(row){
  const dept=row.department||'';
  row.reserved??={};
  if(!Object.hasOwn(row.reserved,dept)){
   const n=(last.get(dept)||0)+1;
   row.reserved[dept]=n;
   last.set(dept,n)
  }
  row.serial=row.reserved[dept]
 }
 for(const row of rows){
  if(row.kind!=='ticket'||(row.serial&&row.reserved?.[row.department||'']===row.serial))continue;
  assign(row);
  save(row)
 }
 return assign
}
// The previous version promised local-only storage. Transfer only a reviewed copy.
async function legacyRecords(){
 if(typeof indexedDB==='undefined')return [];
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('hotline-private-tickets',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('records',{keyPath:'id',autoIncrement:true});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error)
 });
 try{
  const rows=await new Promise((resolve,reject)=>{
   const req=db.transaction('records','readonly').objectStore('records').getAll();
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error)
  });
  localNumbers(rows,()=>{});
  return rows.map(r=>({...ticketView(r),originalFiles:r.files||[]}))
 }finally{db.close()}
}
const legacyKey=t=>t.created+'-'+t.id;
function showLegacy(){
 const list=legacyTickets.map((t,i)=>{
  const copy=tickets.find(item=>item.legacyKey===legacyKey(t));
  const action=copy?'<span class="note">Đã chuyển · '+code(copy)+'</span>':btn('importLegacy','Xem và chuyển','btn','data-index="'+i+'"');
  return '<div class="pickRow"><div class="pick"><b>'+esc(code(t))+'</b><p>'+esc(subjectLabel(t))+'</p></div>'+action+'</div>'
 }).join('');
 layer(icon('ticket')+'Ticket trên máy','<p class="note">Chọn Ticket để xem lại trước khi gửi bản sao cho Admin. Hệ thống cấp mã mới và giữ nguyên bản gốc trên máy.</p>'+list,btn('close','Đóng'),'legacy')
}
async function ticketFile(url,opts){
 const path=new URL(url,location.origin);
 if(path.origin!==location.origin||!path.pathname.startsWith('/api/tickets/'))throw Error('Liên kết không hợp lệ.');
 return ticketFetch(path.pathname+path.search,opts)
}
async function getFile(link){
 try{
  const file=await ticketFile(link.href);
  if(!file.ok)throw Error();
  const a=document.createElement('a');a.download=link.textContent.trim();
  a.href=URL.createObjectURL(await file.blob());a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 }catch{errorMsg('Chưa mở được tệp. Vui lòng tải lại Ticket.')}
}
