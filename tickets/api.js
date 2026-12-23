// Older tickets keep their IDs. Reserve a number once per ticket and department,
// including the empty department. Returning to an earlier department reuses it.
const ticketDeptSQL="COALESCE(json_extract(r.payload,'$.department'),'')";
const ticketJoin=`SELECT r.*, n.serial FROM ticket_records r
 LEFT JOIN ticket_numbers n ON n.ticket_id=r.id AND n.department=${ticketDeptSQL}`;
const numberedTicketsSQL=ticketJoin+' WHERE r.owner=?';
async function numberLegacyTickets(db){
 // The first request numbers existing tickets in original creation order.
 // The guard is repeated inside the write for simultaneous first requests.
 if(await db.prepare('SELECT 1 FROM ticket_numbers LIMIT 1').first())return;
 await db.prepare(`INSERT INTO ticket_numbers(ticket_id,department,serial)
  SELECT r.id,${ticketDeptSQL},ROW_NUMBER() OVER(PARTITION BY ${ticketDeptSQL} ORDER BY r.id)
  FROM ticket_records r WHERE kind='ticket' AND NOT EXISTS(SELECT 1 FROM ticket_numbers)`).run()
}
async function saveNumberedTicket(db,write,owner,id){
 // D1 runs the batch in a single transaction. A newly inserted ticket is the
 // highest auto-increment ID in that transaction. Edits always use the given ID.
 const target=id?'r.id=?':'r.id=(SELECT MAX(id) FROM ticket_records)';
 const args=id?[owner,id]:[owner];
 const assign=db.prepare(`INSERT INTO ticket_numbers(ticket_id,department,serial)
  SELECT r.id,${ticketDeptSQL},
   1+COALESCE((SELECT MAX(n.serial) FROM ticket_numbers n WHERE n.department=${ticketDeptSQL}),0)
  FROM ticket_records r WHERE r.owner=? AND ${target} AND r.kind='ticket'
  ON CONFLICT(ticket_id,department) DO NOTHING`).bind(...args);
 const read=db.prepare(numberedTicketsSQL+' AND '+target).bind(...args);
 const [saved,,numbered]=await db.batch([write,assign,read]);
 return saved.results.length?numbered.results[0]:null
}
// Guests retain access on this browser only. No shared anonymous account.
const guestCookie='__Host-ticket_device';
async function deviceToken(env,nonce){
 const key=await crypto.subtle.importKey('raw',encoder.encode(env.HOTLINE_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return nonce+'.'+hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('ticket-device:'+nonce))))
}
async function ticketApi(req,env,admin,leader){
 const error=(message,status=400)=>json({error:message},status);
 const uid=req.headers.get('oai-authenticated-user-id'),url=new URL(req.url),db=env.DB;
 const email=uid?req.headers.get('oai-authenticated-user-email')||'':'';
 let identity=uid,issueCookie='';
 if(!identity&&env.HOTLINE_SESSION_SECRET){
  const cookies=(req.headers.get('Cookie')||'').split(';').map(x=>x.trim());
  const readCookie=name=>cookies.find(x=>x.startsWith(name+'='))?.slice(name.length+1);
  const token=readCookie(guestCookie)||readCookie(guestCookie+'_embed');
  let nonce;
  if(/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)){
   const value=token.slice(0,64);
   if(equalHash(token.slice(65),(await deviceToken(env,value)).slice(65)))nonce=value
  }
  if(!nonce&&req.method==='GET'&&url.pathname==='/api/tickets'&&req.headers.get('X-Ticket')==='open'){
   nonce=hex(crypto.getRandomValues(new Uint8Array(32)));
   issueCookie='='+await deviceToken(env,nonce)+'; Path=/; Max-Age=31536000; Secure; HttpOnly'
  }
  if(nonce)identity='device:'+nonce
 }
 if(!identity&&!admin)return error('Hãy cho phép cookie và tải lại trang Ticket.',401);
 const owner=identity?hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(identity)))):'';
 const visible=(admin?ticketJoin+" WHERE (r.owner=? OR r.kind='ticket')":numberedTicketsSQL)+
   " AND r.kind IN ('ticket','template')";
 const settingsRoute=url.pathname==='/api/tickets/settings';
 if(settingsRoute&&(!leader||req.method!=='POST'||req.headers.get('origin')!==url.origin||req.headers.get('x-ticket')!=='1'))
  return error('Chỉ Leader/Manager được quản lý trường Ticket.',403);
 const settingsKey=sharedRoot+'ticket-settings.json';
 const stored=await env.BUCKET.get(settingsKey);
 const settings=stored?await new Response(stored.body).json():ticketDefaults();
 // Settings saved before the trash was introduced have no removed indices.
 settings.removed??=ticketOptionIds();
 if(settingsRoute){
  if(Number(req.headers.get('Content-Length'))>524288)return error('Cấu hình quá lớn.',413);
  const conflict=()=>error('Cấu hình đã thay đổi. Hãy đóng cửa sổ và làm mới trước khi sửa.',409);
  let next;
  try{
   const raw=(await req.formData()).get('settings');
   if(typeof raw!=='string'||raw.length>262144)return error('Cấu hình không hợp lệ.');
   const input=JSON.parse(raw);
   if(input?.revision!==settings.revision)return conflict();
   next=validateTicketSettings(input,settings)
  }catch(e){return error(e instanceof SyntaxError?'Cấu hình không hợp lệ.':e.message)}
  const written=await env.BUCKET.put(settingsKey,JSON.stringify(next),{onlyIf:stored?{etagMatches:stored.etag}:{etagDoesNotMatch:'*'}});
  return written?json(next):conflict()
 }
 function clean(r){
  const v=ticketView(JSON.parse(r.payload),settings.departments),mine=r.owner===owner;
  if(!mine){v.bcc='';delete v.legacyKey}
  return {...v,mine,id:r.id,serial:r.serial,version:r.version,time:r.modified,created:r.created,kind:r.kind}
 }
 const route=url.pathname.match(/^\/api\/tickets(?:\/(\d+)(?:\/(\d+))?)?$/);
 if(!route)return error('Không tìm thấy.',404);
 const [,id,index]=route;
 if(index==null)await numberLegacyTickets(db);
 if(!id&&req.method==='GET'){
   const records=await db.prepare(visible+' ORDER BY r.modified DESC').bind(owner).all();
   const items=records.results.map(clean);
   const response=json(url.searchParams.has('fields')?{items,settings}:items);
   if(issueCookie){
    response.headers.append('Set-Cookie',guestCookie+issueCookie+'; SameSite=Lax');
    response.headers.append('Set-Cookie',guestCookie+'_embed'+issueCookie+'; SameSite=None; Partitioned')
   }
   if(email)response.headers.set('X-Ticket-Email',encodeURIComponent(email));
   return response
 }
 const row=id?await db.prepare(visible+' AND r.id=?').bind(owner,+id).first():null;
 if(id&&!row)return error('Không tìm thấy Ticket.',404);
 const old=row?JSON.parse(row.payload):{};
 if(index!=null){
  if(url.searchParams.has('version')&&Number(url.searchParams.get('version'))!==row.version)return error('Ticket đã thay đổi.',409);
  const file=old.files?.[Number(index)];
  if(!file||req.method!=='GET')return error('Không tìm thấy tệp.',404);
  const object=await env.BUCKET.get(file.key);
  if(!object)return error('Không tìm thấy tệp.',404);
  return new Response(object.body,{headers:{'Content-Type':'application/octet-stream','X-File-Size':String(file.size),'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/'/g,"%27")}});
 }
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin||req.headers.get('x-ticket')!=='1')return error('Thao tác không hợp lệ.',403);
 if(Number(req.headers.get('Content-Length'))>11*1024*1024)return error('Tổng tệp tối đa 10 MB.',413);
 if(!owner&&!row)return error('Hãy cho phép cookie và tải lại trang Ticket.',401);
 const form=await req.formData();
 const stale=()=>error('Ticket đã thay đổi. Tải lại trang để xem bản mới.',409);
 if(row&&Number(form.get('version'))!==row.version)return stale();
 const kind=row?.kind||(form.get('kind')==='template'?'template':'ticket');
 const action=String(form.get('action')||'').trim();
 if(action==='delete'){
  if(!leader)return leaderOnly();
  if(!row||kind!=='ticket')return error('Chọn một Ticket đã lưu.');
  // Keep only the ID reservation so cascading deletes cannot recycle a department serial.
  const deleted=await db.prepare(`UPDATE ticket_records
   SET kind='deleted',owner='',payload='{}',modified=?,version=version+1
   WHERE id=? AND kind='ticket' AND version=? RETURNING id`).bind(Date.now(),row.id,row.version).first();
  if(!deleted)return stale();
  const keys=(old.files||[]).map(file=>file.key);
  if(keys.length){
   try{await env.BUCKET.delete(keys)}
   catch{return json({removed:deleted.id,warning:'Đã xóa Ticket nhưng chưa dọn được tệp trong kho lưu trữ.'})}
  }
  return json({removed:deleted.id})
 }
 if(kind==='ticket'){
  if(action&&!row)return error('Cần Ticket đã lưu để thực hiện thao tác.');
  if(row&&row.owner!==owner&&!['start','finish','flag'].includes(action))return error('Chỉ người tạo được sửa nội dung Ticket.',403);
  if(!leader){
   if(action==='finish'||action==='start'||(!action&&(old.status===2||Number(form.get('status'))!==(old.status??0))))
    return error('Chỉ Leader/Manager được thay đổi trạng thái Ticket.',403)
  }
  if(!action&&email){
   // This is the notification address only. Access stays tied to the authenticated owner ID.
   const chosen=String(form.get('creatorEmail')||'').trim();
   const allowed=[email,old.creatorEmail,...settings.emails].find(address=>address&&address.toLowerCase()===chosen.toLowerCase());
   if(!allowed&&form.get('creatorFromList')==='1')return error('Email vừa bị gỡ khỏi danh sách. Vui lòng làm mới và chọn lại.',409);
   form.set('creatorEmail',allowed||old.creatorEmail||email)
  }
 }
 if(kind==='template'&&form.get('remove')==='1'&&row){
   await db.prepare('DELETE FROM ticket_records WHERE id=? AND owner=? AND version=?').bind(row.id,owner,row.version).run();
   return json({removed:row.id})
 }
 let v,uploads;
 try{({v,uploads}=ticketChange(form,{...old,id:row?.id},kind,settings))}
 catch(e){return error(e.message)}
 delete v.id;
 if(!row&&kind==='ticket'&&form.has('legacyKey')){
  const key=String(form.get('legacyKey'));
  if(!/^\d{1,16}-\d{1,16}$/.test(key))return error('Ticket trên máy không hợp lệ.');
  v.legacyKey=key
 }
 const added=[];
 try{
  for(const file of uploads){
    const key='ticket-files/'+owner+'/'+crypto.randomUUID();
    await env.BUCKET.put(key,await file.arrayBuffer());
    added.push(key);v.files.push({key,name:file.name,size:file.size})
  }
  const now=Date.now();
  if(kind==='ticket'){
   // Only a transition to closed supplies a timestamp. A legacy edit time is not a close time.
   if(v.status!==2)v.closedAt=null;
   else if(old.status!==2)v.closedAt=now;
   else v.closedAt=old.closedAt??null
  }
  const payload=JSON.stringify(v);
  const write=row?
   db.prepare('UPDATE ticket_records SET payload=?,modified=?,version=version+1 WHERE owner=? AND id=? AND version=? RETURNING *').bind(payload,now,row.owner,row.id,row.version):
   v.legacyKey?
   db.prepare(`INSERT INTO ticket_records(owner,kind,created,modified,version,payload)
    SELECT ?,?,?,?,1,? WHERE NOT EXISTS(SELECT 1 FROM ticket_records
     WHERE owner=? AND json_extract(payload,'$.legacyKey')=?) RETURNING *`).bind(owner,kind,now,now,payload,owner,v.legacyKey):
   db.prepare('INSERT INTO ticket_records(owner,kind,created,modified,version,payload) VALUES(?,?,?,?,1,?) RETURNING *').bind(owner,kind,now,now,payload);
  const saved=kind==='template'?await write.first():
    row?.serial && (old.department||'')===(v.department||'')?
      await write.first().then(r=>r&&{...r,serial:row.serial}):
      await saveNumberedTicket(db,write,row?.owner||owner,row?.id);
  if(!saved){if(added.length)await env.BUCKET.delete(added);return !row&&v.legacyKey?error('Ticket đã được chuyển. Hãy làm mới danh sách.',409):stale()}
  if(old.files?.length&&row?.owner===owner&&form.get('clearFiles')==='1'&&!form.get('action'))await env.BUCKET.delete(old.files.map(f=>f.key)).catch(()=>{});
  return json(clean(saved))
 }catch{
  if(added.length)await env.BUCKET.delete(added).catch(()=>{});
  return error('Chưa lưu được Ticket. Kiểm tra tệp và thử lại.',503)
 }
}
