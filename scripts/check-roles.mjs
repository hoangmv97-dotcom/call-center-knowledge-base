import {localStore} from './local-db.mjs';
import worker from '../dist/server/index.js';
import assert from 'node:assert/strict';
const origin='https://test.invalid',env=localStore(),objects=new Map();
env.BUCKET={
 async head(key){return this.get(key)},
 async get(key){
   const obj=objects.get(key);
   return obj?{...obj,key,arrayBuffer:async()=>new Response(obj.data).arrayBuffer(),body:new Response(obj.data).body,json:async()=>JSON.parse(obj.data),text:async()=>obj.data}:null
 },
 async put(key,data,{onlyIf,httpMetadata,customMetadata}={}){
   if(data instanceof ReadableStream)data=new Uint8Array(await new Response(data).arrayBuffer());
   if(onlyIf?.etagMatches&&objects.get(key)?.etag!==onlyIf.etagMatches)return null;
   if(onlyIf?.etagDoesNotMatch==='*'&&objects.has(key))return null;
   const etag=crypto.randomUUID();const obj={etag,data,httpMetadata,customMetadata,size:data.byteLength??data.length};objects.set(key,obj);return obj
 },
 async delete(key){for(const k of [key].flat())objects.delete(k)}
};
const leaderPass=crypto.randomUUID(),editorPass=crypto.randomUUID(),salt='1'.repeat(32);
const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(leaderPass),'PBKDF2',false,['deriveBits']);
const hash=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:new TextEncoder().encode(salt)},key,256);
env.HOTLINE_SESSION_SECRET=crypto.randomUUID();
env.HOTLINE_ADMIN_BOOTSTRAP=salt+'.'+Buffer.from(hash).toString('hex');
async function call(path,method='GET',data,cookie,expected=200,headers={}){
 const ticket=path.startsWith('/api/tickets');
 const body=ticket&&data?new FormData():data?JSON.stringify(data):undefined;
 if(ticket&&data)for(const [k,v] of Object.entries(data))body.set(k,v);
 const res=await worker.fetch(new Request(origin+path,{method,body,headers:{
   origin,'oai-authenticated-user-id':'tester',...(cookie?{cookie,'X-Hotline-Admin':'1'}:{}),
   ...(ticket?{'X-Ticket':'1'}:{'Content-Type':'application/json'}),...headers
 }}),env,{});
 if(res.status!==expected)assert.fail(method+' '+path+' expected '+expected+' got '+res.status+' '+(await res.text()).slice(0,150));
 return res
}
const auth=(path,data,cookie,expected)=>call('/api/admin/'+path,'POST',data,cookie,expected);
const login=async(role,password)=>(await auth('login',{role,password})).headers.get('set-cookie').split(';')[0];
const leader=await login('leader',leaderPass);
await auth('login',{role:'editor',password:leaderPass},null,403);
await auth('editor',{password:leaderPass,next:editorPass},null,403);
await auth('editor',{password:leaderPass,next:leaderPass},leader,400);
await auth('editor',{password:leaderPass,next:editorPass},leader);
const editor=await login('editor',editorPass);
await auth('login',{role:'leader',password:editorPass},null,403);
for(const path of ['password','editor','disable-editor']){
 await auth(path,{password:editorPass,next:crypto.randomUUID()},editor,403);
 await auth(path,{password:leaderPass,next:crypto.randomUUID()},editor,403);
 await auth(path,{password:leaderPass,next:crypto.randomUUID()},null,403);
}
// Switching roles always requires the password for the destination role.
await auth('login',{role:'editor',password:leaderPass},leader,403);
await auth('login',{role:'leader',password:editorPass},editor,403);
for(const [cookie,role,password] of [[leader,'editor',editorPass],[editor,'leader',leaderPass]]){
 const switched=await auth('login',{role,password},cookie);
 const active=switched.headers.get('set-cookie').split(';')[0];
 const page=await (await call('/hotline','GET',null,active)).text();
 assert.ok(page.includes('data-role="'+role+'" data-edition="site"'));
}
for(const [cookie,role] of [[leader,'leader'],[editor,'editor']]){
 const page=await (await call('/?khu=tickets','GET',null,cookie)).text();
 assert.doesNotMatch(page,/Leader\/Manager|Leader ✓|adminButton\(/);
 assert.match(page,/ui\('Phân quyền'\),actionIcons.lock,openPermissions/);
 assert.ok(page.includes('data-role="'+role+'" data-edition="site"'));
}
await auth('salesforce-fields',null,null,403);
await call('/api/admin/salesforce-fields','POST',null,null,403,{'X-Hotline-Admin':'1'});
for(const cookie of [leader,editor]){
 await auth('salesforce-fields',null,cookie,204);
 await call('/api/admin/salesforce-fields','POST',null,cookie,403,{'X-Hotline-Admin':'0'});
}
const leave='/api/shrinkage';
const form={id:crypto.randomUUID(),teamId:'call-center',team:'Team Call Center',agent:'Agent A',type:'leave',note:'Test',dateOnly:true,start:'2026-12-24T00:00',end:'2026-12-24T23:59',status:'pending'};
for(const status of ['approved','rejected'])await call(leave,'POST',{...form,status},editor,403);
const submitted=(await (await call(leave,'POST',form,null,201)).json()).registration;
const edited=(await (await call(leave,'PUT',{...submitted,note:'Updated'},editor)).json()).registration;
assert.equal(edited.status,'pending');
await call(leave,'DELETE',edited,editor,403);
await call(leave,'PUT',edited,null,403);
for(const status of ['approved','rejected'])await call(leave,'PUT',{...edited,status},editor,403);
const approved=(await (await call(leave,'PUT',{...edited,status:'approved'},leader)).json()).registration;
assert.equal(approved.status,'approved');
assert.equal((await (await call(leave)).json()).registrations[0].status,'approved');
await call(leave,'PUT',{...approved,status:'pending'},editor,403);
await call(leave,'PUT',{...approved,note:'changed'},editor,403);
await call(leave,'DELETE',approved,leader,204);
const api='/api/tickets',t={subject:'Ticket',body:'Test',creatorEmail:'test@example.org',name:'Agent A',team:0,priority:1,status:0,department:'brand'};
await call(api,'POST',{...t,status:2},editor,403);
let ticket=await (await call(api,'POST',t,editor)).json(),route=api+'/'+ticket.id;
ticket=await (await call(route,'POST',{...t,version:ticket.version,subject:'Changed'},editor)).json();
for(const action of ['start','finish','delete'])await call(route,'POST',{version:ticket.version,action},editor,403);
await call(route,'POST',{...t,version:ticket.version,status:2},editor,403);
ticket=await (await call(route,'POST',{action:'finish',version:ticket.version},leader)).json();
assert.equal(ticket.status,2);
await call(route,'POST',{action:'start',version:ticket.version},editor,403);
await call(route,'POST',{action:'start',version:ticket.version},leader);
await call(api+'/settings','POST',{},editor,403);
for(const path of ['overview-fields','appearance-effects'])await call('/api/'+path,'PUT',{},editor,403);
for(const path of ['/api/schedule','/api/project-schedule']){
 const shift={id:crypto.randomUUID(),date:'2026-12-24',team:'call-center',title:'Test',start:'09:00',end:'17:00'};
 await call(path,'PUT',[shift],editor,200,{'If-Match':'0'});
 const {shifts,revision}=await (await call(path)).json();
 assert.equal(shifts[0].id,shift.id);
 await call(path,'PUT',[],editor,403,{'If-Match':revision});
}
const qa='/api/quality-reports/outbound',week={week:'W51',overall:null,channels:[],agents:[{id:crypto.randomUUID(),name:'A',score:96}]};
await call(qa,'PUT',{week,revision:'0'},editor);
const {revision}=await (await call(qa)).json();
await call(qa,'PUT',{week:{...week,agents:[]},revision},editor,403);
await call(qa,'PUT',{deleteWeek:week.week,revision},editor,403);
const doc=await (await call('/api/data')).json();
const docSave=(data,rev,code)=>call('/api/data','PUT',data,editor,code,{'If-Match':rev});
doc.data.items.push({id:crypto.randomUUID(),title:'Test',tab:doc.data.parentOrder[0]});
const written=await (await docSave(doc.data,doc.revision,200)).json();
doc.data.items.at(-1).title='Updated';
const updated=await (await docSave(doc.data,written.revision,200)).json();
const parent='p_'+crypto.randomUUID();
doc.data.parentOrder.push(parent);
doc.data.tabs[parent]={l:'Mục thử',submodules:['A']};
(doc.data.fields||={})[parent]=[{key:'x_trial',label:'Thử',type:'text'}];
doc.data.items.at(-1).tab=parent;
const created=await (await docSave(doc.data,updated.revision,200)).json();
doc.data.fields[parent][0].label='Đã sửa';
doc.data.tabs[parent].submodules=['B'];
const renamed=await (await docSave(doc.data,created.revision,200)).json();
doc.data.items.pop();
delete doc.data.fields[parent];
delete doc.data.tabs[parent];
doc.data.parentOrder.pop();
const removed=await (await docSave(doc.data,renamed.revision,200)).json();
const saved=await (await call('/api/data')).json();
assert.equal(saved.data.tabs[parent],undefined);
assert.equal(saved.data.items.length,doc.data.items.length);
await docSave({...doc.data,title:'Other'},removed.revision,403);
await call('/api/data','PUT',doc.data,null,403,{'If-Match':removed.revision});
await call('/api/data','PUT',doc.data,editor,403,{'If-Match':removed.revision,'X-Hotline-Admin':'0'});
await call('/api/data/backup','GET',null,editor,403);
// Persist edits to one knowledge-base record without rewriting other modules in the request.
const single='/api/data?record=1',baseRecord=structuredClone(saved.data.items[0]);
let current=removed.revision;
async function writeOne(record,originalId=null){
 const payload={record,originalId};
 const response=await call(single,'PUT',payload,editor,200,{'If-Match':current});
 current=(await response.json()).revision;
 const state=await (await call('/api/data')).json();
 assert.deepEqual(state.data.items.find(row=>row.id===record.id),record);
 assert.deepEqual(state.data.items.find(row=>row.id===baseRecord.id),baseRecord);
}
for(const tab of saved.data.parentOrder){
 const record={id:crypto.randomUUID(),title:'Thông báo thử',tab,cat:'Thử',desc:tab==='sp'?'Mã SP: A\nGiá bán: 388,800đ':'Nội dung'};
 await writeOne(record);
 await writeOne({...record,title:'Tiêu đề mới',desc:record.desc+' đã sửa'},record.id);
}
const uploadId=crypto.randomUUID(),fileName='Tài liệu thử.pdf',filePath='/api/attachments/~uploads/'+uploadId;
const fileSize=7*1024*1024,partSize=3*1024*1024;
const upload=(offset,bytes,cookie=editor)=>worker.fetch(new Request(origin+filePath+'?name='+encodeURIComponent(fileName)+'&total='+fileSize+'&offset='+offset,{
 method:'PUT',headers:{origin,'Content-Length':String(bytes.length),...(cookie?{cookie,'X-Hotline-Admin':'1'}:{})},body:bytes
}),env,{});
assert.equal((await upload(0,Buffer.alloc(partSize),null)).status,403);
assert.equal((await upload(2*partSize,Buffer.alloc(fileSize-2*partSize))).status,409);
let attachment;
for(let offset=0;offset<fileSize;offset+=partSize){
 const chunk=Buffer.alloc(Math.min(partSize,fileSize-offset),offset/partSize+1);
 const response=await upload(offset,chunk);
 assert.equal(response.status,offset+partSize<fileSize?202:201);
 if(response.status===201)attachment=await response.json();
}
assert.equal(attachment.size,fileSize);
assert.equal(attachment.name,fileName);
assert.equal([...objects.keys()].some(k=>k.includes('/pending/')),false);
const file=Buffer.from(await (await call(filePath)).arrayBuffer());
assert.equal(file.length,fileSize);
assert.deepEqual([file[0],file[partSize],file.at(-1)],[1,2,3]);
const product={id:crypto.randomUUID(),title:'Cập Nhật Sản Phẩm',tab:saved.data.parentOrder[0],attachments:[attachment]};
await writeOne(product);
await writeOne({...product,title:'Cập Nhật Sản Phẩm mới'},product.id);
await call(single,'PUT',{record:product,originalId:product.id},null,403,{'If-Match':current});
await call(single,'PUT',{record:product,originalId:product.id},editor,409,{'If-Match':removed.revision});
await call(single,'PUT',{record:product,originalId:null},editor,400,{'If-Match':current});
assert.equal((await (await call('/api/data')).json()).revision,current);
console.log('OK: single-record creation and edits in '+saved.data.parentOrder.length+' sections, 7 MiB attachment round trip, rejected stale or incomplete writes.');
const appearance='/api/appearance-effects',config='/api/overview-fields';
const priorEffects=await (await call(appearance)).json();
const effects={...priorEffects.effects,revision:priorEffects.revision};
const effect=Object.keys(effects.christmas)[0];
effects.christmas[effect]=!effects.christmas[effect];
await call(appearance,'PUT',effects,leader);
assert.equal((await (await call(appearance)).json()).effects.christmas[effect],effects.christmas[effect]);
await call(config,'PUT',[{id:'shrinkage',name:'Đăng Ký Off',fields:[{id:crypto.randomUUID(),name:'Ghi chú',value:'Thử'}]}],leader,200,{'If-Match':'0'});
assert.equal((await (await call(config)).json()).fields[0].fields[0].value,'Thử');
const hotlineQA='/api/quality-reports/call-center';
await call(hotlineQA,'PUT',{week,revision:'0'},editor);
for(const path of [qa,hotlineQA])assert.equal((await (await call(path)).json()).weeks[0].week,week.week);
console.log('OK: settings, QA for both teams, registrations, schedules and project read back after save.');
const next=crypto.randomUUID();
await auth('editor',{password:leaderPass,next},leader);
await call(leave,'GET',null,editor,401);
const replacement=await login('editor',next);
await auth('disable-editor',{password:leaderPass},leader);
await call(leave,'GET',null,replacement,401);
await auth('salesforce-fields',null,replacement,403);
await auth('login',{role:'editor',password:next},null,403);
await call(leave,'GET',null,leader);
const newOwnerPass=crypto.randomUUID();
await auth('password',{password:leaderPass,next:newOwnerPass},leader);
await call(leave,'GET',null,leader,401);
await auth('salesforce-fields',null,leader,403);
await auth('login',{role:'leader',password:leaderPass},null,403);
const renewedOwner=await login('leader',newOwnerPass);
await call(leave,'GET',null,renewedOwner);
console.log('OK: Agent, Admin, Owner access, status changes, protected deletes, settings, rotation and revocation.');
