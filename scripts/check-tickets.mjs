import {localStore} from './local-db.mjs';
import worker from '../dist/server/index.js';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const env=localStore(),origin='https://test.invalid';
async function adminSession(store){
 const password=crypto.randomUUID(),salt='1'.repeat(32);
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const hash=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:new TextEncoder().encode(salt)},key,256);
 store.HOTLINE_SESSION_SECRET=crypto.randomUUID();
 store.HOTLINE_ADMIN_BOOTSTRAP=salt+'.'+Buffer.from(hash).toString('hex');
 const login=await worker.fetch(new Request(origin+'/api/admin/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({password})}),store,{});
 assert.equal(login.status,200);
 return {'X-Hotline-Admin':'1',cookie:login.headers.get('set-cookie').split(';')[0]}
}
const adminHeaders=await adminSession(env);
const model=readFileSync('tickets/model.js','utf8')+readFileSync('tickets/validate.js','utf8');
const {ticketDepartments,ticketChange,ticketView}=Function(model+';return {ticketDepartments,ticketChange,ticketView}')();
assert.deepEqual(ticketDepartments.map(a=>a[1]),['Brand','Customer Experience','MarTech','IT','Sales','Promotion','Phát Triển Khách Hàng','Kế Toán','Legal','Truyền Thông','Nhân Sự','Call Center Leader','Hotline','Quality Assurance','Outbound']);
async function request(path,values,user='a'){
 const headers={origin,'X-Ticket':'1'};
 if(user)headers['oai-authenticated-user-id']=user;
 if(user==='a')Object.assign(headers,adminHeaders);
 const body=values?new FormData():null;
 if(values)for(const [k,v] of Object.entries(values))body.append(k,v);
 return worker.fetch(new Request(origin+path,{headers,method:body?'POST':'GET',body}),env,{})
}
const api='/api/tickets';
const page=await(await request('/?khu=tickets')).text();
assert.match(page,/data-edition="site"/);
assert.ok(page.includes("['tickets','Call Center Ticket'"));
assert.ok(page.includes("if(active?.[0]==='tickets')mountTickets"));
for(const path of ['/','/hotline','/?khu=outbound','/?khu=quality','/?khu=project','/api/overview-fields'])assert.equal((await request(path)).status,200,path);
const form={creatorEmail:'author@example.org',department:'brand',subject:'Kiểm tra #02',body:'Xin chào\nCảm ơn!',name:'Agent A',team:0,priority:1,status:0,to:'to@example.org',cc:'cc@example.org',bcc:'bcc@example.org'};
assert.equal((await request(api,null,'')).status,401);
assert.equal((await request(api,{...form,department:'other'})).status,400);
assert.equal((await request(api,{...form,department:'brand'},'')).status,401);
const entries=[];
for(const [i,[department]] of ticketDepartments.entries()){
 const attachment=new File(['data-'+department],'Mẫu.pdf');
 const post={...form,department,attachment};
 const result=await request(api,post);
 assert.equal(result.status,200);
 const t=await result.json();entries.push(t);
 assert.equal(t.dep,i);assert.deepEqual(t.files,['Mẫu.pdf']);
 for(const k of ['to','cc','bcc','subject','body'])assert.equal(t[k],form[k]);
 const route=api+'/'+t.id+'/0?version=1';
 assert.equal(await(await request(route)).text(),'data-'+department);
 assert.equal((await request(route,null,'b')).status,404);
 const data=new FormData();
 for(const [k,v] of Object.entries(post))data.append(k,v);
 const {v,uploads}=ticketChange(data,{},'ticket');
 v.files.push(...uploads);
 assert.equal(ticketView(v).dep,i);
 assert.deepEqual(ticketView(v).files,t.files);
}
assert.equal((await(await request(api,null,'b')).json()).length,0);
const list=await(await request(api)).json();
assert.equal(list.length,ticketDepartments.length);
const sharedIcons=page.slice(page.indexOf('const actionIcons='),page.indexOf('function leaveAdmin('));
assert.ok(sharedIcons.includes('refresh:'));
const pane=sharedIcons+page.slice(page.indexOf('function mountTickets('),page.indexOf('function renderHub('));
assert.ok(pane.includes('Chuyển sang Outlook'));assert.ok(pane.includes('Chuyển kèm tệp'));
assert.doesNotMatch(pane,/Tải .eml|Dữ liệu mẫu|Kho vận|IT Support|Marketing|Kinh doanh/);
const el=(props={})=>Object.assign({value:'',children:[],classList:{add(){},toggle(){}},setAttribute(){},append(...kids){this.children.push(...kids)},parentElement:{setAttribute(){}},addEventListener(){},querySelectorAll(){return []}},props);
const nodes={},shadow=el({querySelector:s=>nodes[s]??=el()});
const outlook=el({location:{},open(url){this.web=url}});
shadow.addEventListener=(event,callback)=>{if(event==='click')shadow.click=callback};
const click=act=>shadow.click({target:{closest:q=>q==='[data-act]'?{dataset:{act}}:null}});
const h=(tag,props,kids)=>el({isConnected:true,...props,children:kids||[],attachShadow:()=>shadow});
const nav=el();
const signals=[];
class Channel{postMessage(value){signals.push(value)}}
const mount=Function('iconLibrary','fetch','location','h','navIcon','window','document','BroadcastChannel',pane.replace('loadRecords().then','return loadRecords().then').replace(' const deepId=', ' return {code,opt,ticketTimes,recipientBook,showAfterSave,records,showTicket,newTicket,mailTools,loadRecords,updateSaved,refreshTickets,find:id=>tickets.find(t=>t.id===id)}; const deepId=')+';return mountTickets;')({get:key=>[key,key]},(path,options)=>request(path,options?.body?Object.fromEntries(options.body):undefined),{href:origin+'/?khu=tickets'},h,glyph=>el({glyph}),outlook,{hidden:false},Channel);
const frontendFetch=(path,options)=>request(path,options?.body?Object.fromEntries(options.body):undefined);
const controls=await mount(el(),nav,true,frontendFetch,true);
assert.equal(nav.children.length,ticketDepartments.length+3);
assert.deepEqual(nav.children.slice(-3).map(item=>item.children[2].title),['HL','QA','OB']);
assert.deepEqual(nav.children.slice(-3).map(item=>item.children[0].glyph),['headset','check','phone']);
assert.equal(new Set(nav.children.slice(3).map(item=>item.children[0].glyph)).size,ticketDepartments.length);
for(const [i,[id,name]] of ticketDepartments.entries()){
 const option=nav.children[i+3];
 assert.equal(option.title,name);
 const expected='CC-'+ticketDepartments[i][3]+'-'+'000001';
 assert.ok(controls.opt('dep',i).includes('value="'+i+'" selected>'+name+'</option>'));
 assert.ok(controls.opt('dep',null,true).includes('>'+name+'</option>'));
 assert.equal(option.children[2].textContent,1);
 option.onclick();
 assert.ok(nodes['#heading'].innerHTML.startsWith(name+' '));
 assert.ok(nodes['#rows'].innerHTML.includes('class="code">'+expected));
 assert.ok(nodes['#rows'].innerHTML.includes('<td>'+name+'</td>'));
 assert.equal(nodes['#rows'].innerHTML.split('<tr ').length,2)
}
assert.equal(controls.code({id:9,serial:3,dep:12}),'CC-HL-000003');
assert.equal(controls.code({id:12,serial:3,dep:13}),'CC-QA-000003');
assert.equal(controls.code({id:3000001,serial:1000001,dep:14}),'CC-OB-1000001');
nav.children[0].onclick();
for(const term of ['cc-mt-000001','CSKH-000003']){
 nodes['#q'].value=term;
 nodes['#q'].oninput();
 assert.equal(nodes['#rows'].innerHTML.split('<tr ').length,2);
 assert.match(nodes['#rows'].innerHTML,/CC-MT-000001/);
 assert.doesNotMatch(nodes['#rows'].innerHTML,/CSKH-000003/);
}
nav.children[0].onclick();
const record=api+'/1';
assert.equal((await request(record,{...form,version:1,department:'hr'})).status,200);
assert.equal((await request(record,{...form,version:1,department:'it'})).status,409);
assert.equal((await request(record+'/0?version=1')).status,409);
assert.equal((await(await request(record,{version:2,action:'start'})).json()).dep,10);
assert.equal((await(await request(record,{version:3,action:'finish'})).json()).status,2);
for(const action of ['sent','undo'])assert.equal((await request(record,{version:4,action})).status,400);
await env.DB.prepare("UPDATE ticket_records SET payload=json_set(payload,'$.sentAt',1234) WHERE id=1").run();
const editOld=await request(record,{...form,version:4,status:2,department:'hr',subject:'Cập nhật sau khi gửi'});
assert.equal(editOld.status,200);
assert.equal((await editOld.json()).subject,'Cập nhật sau khi gửi');
assert.doesNotMatch(pane,/Mở Outlook Web|xác nhận gửi|xác nhận đã gửi|\bsentAt\b/i);
const tmp=await(await request(api,{...form,kind:'template',title:'Test'})).json();
assert.equal(tmp.kind,'template');assert.equal(tmp.bcc,undefined);
assert.equal((await request(api+'/'+tmp.id,{version:1,remove:1})).status,200);
// Ticket details are required, whereas the complete outgoing message is optional.
const defaults={team:0,status:0,priority:1};
const internal={...defaults,subject:'Hỗ trợ nội bộ',body:'Nội dung nội bộ',name:'Agent A',creatorEmail:'author@example.org'};
for(const key of [...Object.keys(internal),'department']){
 const missing={...internal,department:'brand',[key]:'  '};
 assert.equal((await request(api,missing)).status,400,key);
 delete missing[key];
 assert.equal((await request(api,missing)).status,400,key);
}
const draft=new FormData();
for(const [k,v] of Object.entries(internal))draft.set(k,v);
draft.set('dep','0');
const blank=await controls.records('',draft);
assert.equal(blank.dep,0);
for(const k of ['to','cc','bcc'])assert.equal(blank[k],'');
assert.deepEqual(blank.files,[]);
assert.equal(blank.name,internal.name);
assert.equal(blank.subject,internal.subject);
nav.children[0].onclick();
await controls.loadRecords();
assert.match(nodes['#rows'].innerHTML,/Hỗ trợ nội bộ/);
assert.doesNotMatch(nodes['#rows'].innerHTML,/undefined/);
assert.doesNotMatch(pane,/cskh@vitadairy|Kiểm tra người gửi|Kiểm tra ô Từ/);
const dlg=nodes['#layer'],field=()=>el({focus(){this.onfocus?.()},removeAttribute(){}});
const f=el({querySelector:()=>field(),elements:{to:field(),cc:field(),bcc:field(),dep:field(),subject:field(),priority:el({value:'1'})}});
dlg.showModal=()=>{dlg.open=true};
dlg.close=()=>{dlg.open=false};
dlg.querySelector=q=>q==='form'?f:field();
controls.newTicket();
assert.match(dlg.innerHTML,/<details class="wide recipients"><summary>Gửi email \(tùy chọn\)<\/summary>/);
assert.ok(dlg.innerHTML.indexOf('Thông tin Ticket')<dlg.innerHTML.indexOf('Email người tạo'));
assert.ok(dlg.innerHTML.indexOf('Đính kèm')<dlg.innerHTML.indexOf('Mẫu email'));
for(const key of ['creatorEmail','name','team','dep','priority','subject','body','attachment','to','cc','bcc']){
 const tag=dlg.innerHTML.match(new RegExp('<[^>]+name="'+key+'"[^>]*>'))?.[0];
 assert.ok(tag,key);
 assert.equal(tag.includes('required'),!['attachment','to','cc','bcc'].includes(key),key)
}
assert.match(dlg.innerHTML,/Tạo Ticket/);
assert.doesNotMatch(pane,/Lấy từ \.eml|emlFile|subjectOf|Người nhận email, CC và BCC/);
function checkTicketFields(){
 assert.ok(dlg.innerHTML.includes('<summary>Gửi email (tùy chọn)</summary>'));
 assert.ok(dlg.innerHTML.includes('Tiêu đề Ticket'));
 for(const key of ['subject','to','cc','bcc','attachment'])assert.ok(dlg.innerHTML.includes('name="'+key+'"'));
}
checkTicketFields();
assert.equal(dlg.innerHTML.match(/role="combobox"/g).length,3);
const addresses=[
 {dep:4,to:'sales@sample.org',cc:'info@sample.org',bcc:'private@sample.org'},
 {dep:3,to:'IT@sample.org, Info@sample.org',cc:'support@sample.org'}
];
const book=controls.recipientBook(addresses,'to','3');
assert.ok(book[0].related);
assert.equal(book[0].label,'IT');
assert.equal(book.filter(item=>item.address.toLowerCase()==='info@sample.org').length,1);
for(const key of ['to','cc','bcc']){
 const choices=controls.recipientBook(addresses,key,'4');
 assert.equal(choices.some(item=>item.address==='private@sample.org'),key==='bcc');
}
const toBox=f.elements.to,ccBox=f.elements.cc,bccBox=f.elements.bcc;
const toList=nodes['#recipient-to-list'],ccList=nodes['#recipient-cc-list'];
const selectFirst=list=>list.onclick({target:{closest:()=>({dataset:{choice:'0'}})}});
f.elements.dep.value='12';
toBox.focus();toBox.onclick();
assert.equal(toList.hidden,false);
assert.ok(toList.innerHTML.includes('hotlinecrm@vitadairy.com.vn'));
assert.ok(toList.innerHTML.includes('to@example.org'));
assert.doesNotMatch(toList.innerHTML,/bcc@example.org/);
toBox.value='hotlinecrm';toBox.oninput();
selectFirst(toList);
assert.equal(toBox.value,'hotlinecrm@vitadairy.com.vn');
toBox.value+='; to@ex';toBox.oninput();
selectFirst(toList);
assert.equal(toBox.value,'hotlinecrm@vitadairy.com.vn; to@example.org');
toBox.value+=', manual@company.org';toBox.oninput();
assert.equal(toList.hidden,true);
nodes['#recipient-to-toggle'].onclick();
assert.doesNotMatch(toList.innerHTML,/hotlinecrm@vitadairy.com.vn|to@example.org/);
selectFirst(toList);
assert.equal(toBox.value,'hotlinecrm@vitadairy.com.vn; to@example.org; manual@company.org; cc@example.org');
toBox.value='manual@company.org';toBox.onblur();
ccBox.value='cc@';ccBox.oninput();
ccList.children=[el({id:'choice',scrollIntoView(){}})];
const keypress=(field,key)=>field.onkeydown({key,preventDefault(){},stopPropagation(){}});
keypress(ccBox,'ArrowDown');keypress(ccBox,'Enter');
assert.equal(ccBox.value,'cc@example.org');
bccBox.value='bcc@';bccBox.oninput();
assert.match(nodes['#recipient-bcc-list'].innerHTML,/bcc@example.org/);
keypress(bccBox,'Escape');
assert.equal(nodes['#recipient-bcc-list'].hidden,true);
assert.equal(bccBox.value,'bcc@');
for(const key of ['to','cc','bcc','dep'])f.elements[key].value='';
console.log('OK: ranked suggestions, BCC privacy, typed and multiple emails, keyboard and mouse selection.');
for(const [,name] of ticketDepartments)assert.ok(dlg.innerHTML.includes('>'+name+'</option>'));
controls.showTicket(controls.find(1));
assert.match(dlg.innerHTML,/Chỉnh sửa/);
assert.match(dlg.innerHTML,/Gửi Outlook/);
assert.doesNotMatch(dlg.innerHTML,/xác nhận gửi|xác nhận đã gửi/i);
assert.doesNotMatch(nodes['#rows'].innerHTML,/xác nhận gửi/i);
nodes['#formError']=el({scrollIntoView(){}});
click('webMail');
const openedMail=new URL(new URL(outlook.web).searchParams.get('mailtouri'));
assert.equal(openedMail.pathname,form.to);
assert.equal(openedMail.searchParams.get('subject'),'Cập nhật sau khi gửi');
assert.equal(openedMail.searchParams.get('cc'),form.cc);
assert.equal(openedMail.searchParams.get('bcc'),form.bcc);
console.log('OK: send confirmation removed, legacy editing and Outlook Web draft.');
controls.showTicket(blank,true);
assert.ok(dlg.innerHTML.includes('CC-BR-000002'));
assert.match(dlg.innerHTML,/Thêm email/);
assert.match(dlg.innerHTML,/Chuyển sang Outlook/);
assert.doesNotMatch(dlg.innerHTML,/undefined/);
controls.newTicket(blank,'',true);
checkTicketFields();
assert.match(dlg.innerHTML,/class="wide recipients" open/);
const update=new FormData();
for(const [k,v] of Object.entries({...form,version:blank.version,dep:11}))update.set(k,v);
const updated=await controls.records(blank.id,update);
assert.equal(updated.id,blank.id);
assert.equal(updated.dep,11);
controls.showTicket(updated);
assert.ok(dlg.innerHTML.includes('CC-CL-000002'));
controls.newTicket(updated);
assert.ok(dlg.innerHTML.includes('Chỉnh sửa CC-CL-000002'));
console.log('OK: all department codes, legacy search and reassignment.');
for(const web of [false,true]){
 const url=new URL(controls.mailTools.link(updated,web).url);
 const mail=web?new URL(url.searchParams.get('mailtouri')):url;
 assert.equal(mail.pathname,form.to);
 for(const k of ['cc','bcc','subject','body'])assert.equal(mail.searchParams.get(k),form[k].replaceAll('\n','\r\n'))
}
assert.equal((await request(api,{...internal,department:'brand',to:'bad address'})).status,400);
assert.equal((await request(api,{...internal,department:'call-center-leader'})).status,200);
assert.equal((await request(api,{kind:'template',title:'Không có nội dung'})).status,400);
console.log('OK: required ticket details without mail, adding email later, all 5 Outlook fields and department changes');
console.log('OK: 15 departments, navigation/counts, local model, hosted persistence, isolation, edits, files, templates, Outlook fields, main module routes');

// Only a local transition into closed asks about email. No polling or remote prompts.
assert.doesNotMatch(pane,/ticket-alert|dismissStatus|watchTickets|setInterval\(|\?watch=1|Ticket đã được duyệt|Ticket đã đóng|id="toast"/);
const ticket=controls.find(2);
controls.showTicket(ticket);
for(const [action,status] of [['start',1],['finish',2],['reopen',1]]){
 await controls.updateSaved(ticket,action);
 assert.equal(ticket.status,status);
 assert.ok(dlg.innerHTML.includes(['Chờ tiếp nhận','Đang xử lý','Thông Báo'][status]));
 assert.doesNotMatch(dlg.innerHTML,/ticket-alert|dismissStatus/);
 if(action!=='finish'){
  assert.doesNotMatch(dlg.innerHTML,/>Có<\/button>/);
  continue
 }
 assert.match(dlg.innerHTML,/>Có<\/button>/);
 assert.match(dlg.innerHTML,/>Thông Báo<\/h2>/);
 assert.match(dlg.innerHTML,/>Không<\/button>/);
 assert.ok(dlg.innerHTML.includes('#'+controls.code(ticket)));
 assert.equal(outlook.location.href,undefined);
 click('close');
 assert.equal(dlg.open,false);
 assert.equal((await(await request(api)).json()).find(x=>x.id===ticket.id).status,2);
 controls.showTicket(ticket);
 assert.match(dlg.innerHTML,/Báo đã xử lý/);
 controls.showAfterSave(ticket,2,true);
 assert.doesNotMatch(dlg.innerHTML,/>Có<\/button>/);
 controls.showAfterSave(ticket,0,true);
 assert.match(dlg.innerHTML,/>Có<\/button>/);
 click('resolutionMail');
 assert.doesNotMatch(dlg.innerHTML,/>Đóng<\/button>/);
 assert.equal(dlg.innerHTML.match(/data-act="close"/g)?.length,1);
 assert.match(dlg.innerHTML,/<button[^>]+aria-label="Đóng"[^>]*><svg/);
 assert.match(dlg.innerHTML,/>Thông Báo<\/button>/);
 assert.doesNotMatch(dlg.innerHTML,/Gửi Outlook|Chuyển sang Outlook|>Hủy</);
 click('close');
 assert.equal(dlg.open,false);
 assert.equal(outlook.location.href,undefined);
 controls.showTicket(ticket);
 click('resolutionMail');
 const ref='Ticket #'+controls.code(ticket);
 const initial={to:ticket.creatorEmail,subject:'Ticket Status',body:ref+' của Agent A đã được xử lý.'};
 for(const value of Object.values(initial))assert.ok(dlg.innerHTML.includes(value));
 assert.doesNotMatch(dlg.innerHTML,/to@example.org|Mẫu.pdf|Xin chào/);
 const before=structuredClone(ticket);
 for(const draft of [initial,{to:'creator@example.org',subject:'Kiểm tra # &',body:'Đã xử lý & xác nhận'}]){
  const elements=Object.fromEntries(Object.entries(draft).map(([key,value])=>[key,{value}]));
  dlg.onsubmit({target:{elements},preventDefault(){}});
  const mail=new URL(outlook.location.href);
  assert.equal(mail.protocol,'mailto:');
  assert.equal(mail.pathname,draft.to);
  assert.equal(mail.searchParams.get('subject'),draft.subject);
  assert.equal(mail.searchParams.get('body'),draft.body);
  assert.ok(!mail.searchParams.has('cc')&&!mail.searchParams.has('bcc'));
 }
 assert.deepEqual(ticket,before);
 for(const [name,expected] of [['Nguyễn Thị Hân','Nguyễn Thị Hân'],['  ','bạn'],['A & B <QA>','A &amp; B &lt;QA&gt;']]){
  controls.showTicket({...ticket,name});
  click('resolutionMail');
  assert.ok(dlg.innerHTML.includes(ref+' của '+expected+' đã được xử lý.'));
 }
 controls.showTicket(ticket);
}
assert.deepEqual(signals,['refresh','refresh','refresh']);
controls.newTicket(controls.find(3));
const unsaved=dlg.innerHTML;
assert.equal((await request(api+'/3',{...form,version:1,status:1,department:'it'})).status,200);
await controls.refreshTickets();
assert.equal(dlg.innerHTML,unsaved);
assert.equal(controls.find(3).status,1);
controls.showTicket(controls.find(3));
assert.equal((await request(api+'/3',{version:2,action:'finish'})).status,200);
await controls.refreshTickets();
assert.match(dlg.innerHTML,/Mở lại Ticket/);
assert.doesNotMatch(dlg.innerHTML,/>Có<\/button>/);
controls.showTicket({...controls.find(3),creatorEmail:''});
click('resolutionMail');
assert.match(dlg.innerHTML,/hotlinecrm@vitadairy/);
assert.equal((await request(api+'/3',{version:3,action:'start'})).status,200);
await controls.refreshTickets();
assert.doesNotMatch(dlg.innerHTML,/hotlinecrm@vitadairy/);
assert.match(dlg.innerHTML,/Đóng Ticket/);
console.log('OK: Ticket Status template, close and notification actions, edited drafts, reopen, cross-tab refresh, active edits');

// A legacy dataset with global IDs, two departments and a template between tickets.
const oldDB=localStore();
const legacyAdmin=await adminSession(oldDB);
const owner=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('legacy'))).toString('hex');
const legacyRows=['hotline',null,'call-center-leader','hotline'].map((department,i)=>({
 id:i+1,department,kind:department?'ticket':'template',files:[],...defaults
}));
for(const item of legacyRows){
 await oldDB.DB.prepare('INSERT INTO ticket_records(owner,kind,created,modified,version,payload) VALUES(?,?,?,?,?,?)')
  .bind(owner,item.kind,item.id,20-item.id,1,JSON.stringify(item)).run()
}
async function legacy(id='',data){
 const headers={origin,'X-Ticket':'1','oai-authenticated-user-id':'legacy',...legacyAdmin};
 const body=data?new FormData():null;
 if(data)for(const [key,value] of Object.entries(data))body.set(key,value);
 const res=await worker.fetch(new Request(origin+api+(id?'/'+id:''),{headers,method:body?'POST':'GET',body}),oldDB,{});
 assert.equal(res.status,200);
 return res.json()
}
const codes=async()=> (await legacy()).filter(t=>t.kind==='ticket').sort((a,b)=>a.id-b.id).map(controls.code);
assert.deepEqual(await codes(),['CC-HL-000001','CC-CL-000001','CC-HL-000002']);
const sendTicket=(department,id,version)=>legacy(id,{...internal,department,...(version?{version}:{})});
assert.equal(controls.code(await sendTicket('call-center-leader',4,1)),'CC-CL-000002');
assert.equal(controls.code(await sendTicket('hotline')),'CC-HL-000003');
assert.equal(controls.code(await sendTicket('hotline',4,2)),'CC-HL-000002');
assert.equal(controls.code(await sendTicket('call-center-leader')),'CC-CL-000003');
assert.equal(controls.code(await legacy(4,{version:3,action:'finish'})),'CC-HL-000002');
assert.deepEqual(await codes(),['CC-HL-000001','CC-CL-000001','CC-HL-000002','CC-HL-000003','CC-CL-000003']);
const concurrent=await Promise.all(['outbound','outbound','quality-assurance','outbound'].map(dept=>sendTicket(dept)));
assert.deepEqual(concurrent.map(controls.code).sort(),['CC-OB-000001','CC-OB-000002','CC-OB-000003','CC-QA-000001']);
const localNumbers=Function(readFileSync('tickets/local.js','utf8')+';return localNumbers')();
const saved=[];
const assign=localNumbers(legacyRows,entry=>saved.push(entry.id));
assert.deepEqual(saved,[1,3,4]);
assert.deepEqual(legacyRows.map(t=>t.serial),[1,undefined,1,2]);
const moving=legacyRows[3];
moving.department='call-center-leader';assign(moving);assert.equal(moving.serial,2);
const reload=localNumbers(structuredClone(legacyRows),()=>assert.fail('Repeated backfill'));
const fresh={department:'hotline'};reload(fresh);assert.equal(fresh.serial,3);
moving.department='hotline';reload(moving);assert.equal(moving.serial,2);
console.log('OK: legacy tickets, templates, transfers, concurrent allocation, persisted local counters.');

// Run against an isolated store, with the same authenticated admin path as the site.
const teamDB=localStore(),teamAdmin=await adminSession(teamDB);
const agent1={'oai-authenticated-user-id':'creator','oai-authenticated-user-email':'raise@example.org'};
const agent2={'oai-authenticated-user-id':'other'};
async function visit(headers,path='',values=null){
 const body=values?new FormData():null;
 if(body)for(const [key,value] of Object.entries(values))body.set(key,value);
 return worker.fetch(new Request(origin+api+path,{headers:{origin,'X-Ticket':body?'1':'open',...headers},method:body?'POST':'GET',body}),teamDB,{})
}
const raised=await(await visit(agent1,'',{...form,creatorEmail:'alias@example.org',department:'promotion',attachment:new File(['proof'],'proof.txt')})).json();
assert.equal(raised.creatorEmail,'raise@example.org');
const other=await(await visit(agent2,'',{...form,creatorEmail:'someone@example.org'})).json();
assert.equal(other.creatorEmail,'someone@example.org');
const tpl=await(await visit(agent1,'',{...form,kind:'template',title:'Private'})).json();
assert.equal((await visit(teamAdmin,'/'+tpl.id,{version:1,remove:1})).status,404);
assert.equal((await visit({'X-Hotline-Admin':'1',...agent2})).status,401);
assert.equal((await visit(agent2,'/'+raised.id+'/0')).status,404);
assert.equal((await visit(agent2,'/'+raised.id,{version:1,action:'finish'})).status,404);
assert.equal((await visit(agent1,'/'+raised.id,{version:1,action:'finish'})).status,403);
assert.equal((await visit(agent1,'/'+raised.id,{...form,version:1,status:2})).status,403);
assert.equal((await visit(agent1,'',{...form,status:2})).status,403);
assert.equal((await visit(agent1,'',{...form,status:2,action:'flag'})).status,400);
assert.equal((await visit(teamAdmin,'/'+raised.id,{...form,version:1})).status,403);
assert.equal(await(await visit(teamAdmin,'/'+raised.id+'/0')).text(),'proof');
const opened=await visit({});
const browserCookie={cookie:opened.headers.get('set-cookie').split(';')[0]};
assert.deepEqual(await opened.json(),[]);
const anon=await(await visit(browserCookie,'',{...form,department:'hotline',creatorEmail:'device@example.org',legacyKey:'456789-3'})).json();
assert.equal(anon.creatorEmail,'device@example.org');
assert.equal((await visit(browserCookie,'',{...form,legacyKey:'456789-3'})).status,409);
assert.equal((await(await visit(browserCookie)).json()).length,1);
assert.equal((await(await visit({})).json()).length,0);
const team=await(await visit(teamAdmin)).json();
assert.equal(team.length,3);
assert.ok(team.every(t=>t.kind==='ticket'&&t.mine===false&&!t.bcc));
assert.equal((await(await visit(agent2)).json()).length,1);
const adminUI=await mount(el(),el(),true,(url,opts)=>visit(teamAdmin,url.slice(api.length),opts.body?Object.fromEntries(opts.body):null),true);
const firstTicket=adminUI.find(raised.id);
adminUI.showTicket(firstTicket);
assert.match(dlg.innerHTML,/Đóng Ticket/);
assert.doesNotMatch(dlg.innerHTML,/Chỉnh sửa/);
await adminUI.updateSaved(firstTicket,'finish');
assert.equal(firstTicket.status,2);
assert.match(dlg.innerHTML,/người tạo Ticket/);
click('resolutionMail');
assert.match(dlg.innerHTML,/raise@example.org/);
assert.doesNotMatch(dlg.innerHTML,/to@example.org|hotlinecrm@vitadairy/);
assert.equal((await visit(teamAdmin,'/'+raised.id,{version:1,action:'finish'})).status,409);
const mine=(await(await visit(agent1)).json()).find(t=>t.id===raised.id);
assert.equal(mine.status,2);assert.equal(mine.bcc,form.bcc);
assert.equal((await visit(agent1,'/'+raised.id,{version:2,action:'start'})).status,403);
const agentUI=await mount(el(),el(),false,()=>visit(agent1));
agentUI.showTicket(agentUI.find(raised.id));
assert.doesNotMatch(dlg.innerHTML,/Đóng Ticket|Mở lại Ticket|Báo đã xử lý|Chỉnh sửa/);
assert.equal(agentUI.find(other.id),undefined);
agentUI.newTicket();
assert.match(dlg.innerHTML,/Email người tạo/);
assert.match(dlg.innerHTML,/raise@example.org/);
assert.doesNotMatch(dlg.innerHTML,/select name="status"/);
console.log('OK: Admin scope, Agent isolation, creator email, guest separation, files, private templates, status guards.');
const imported=await(await visit(browserCookie,'',{...form,creatorEmail:'requester@example.org',
 legacyKey:'111222333-8',attachment:new File(['old browser file'],'legacy.txt')})).json();
assert.equal(await(await visit(teamAdmin,'/'+imported.id+'/0?version=1')).text(),'old browser file');
assert.equal((await visit(agent2,'/'+imported.id+'/0?version=1')).status,404);
const closedCopy=await(await visit(teamAdmin,'/'+imported.id,{version:1,action:'finish'})).json();
assert.equal(closedCopy.creatorEmail,'requester@example.org');
assert.equal(closedCopy.status,2);
const savedCopies=await(await visit(browserCookie)).json();
assert.equal(savedCopies.find(x=>x.legacyKey==='111222333-8').status,2);
assert.equal((await visit(browserCookie,'/'+imported.id,{...form,version:2})).status,403);
assert.equal((await visit(agent2,'/'+imported.id,{version:2,action:'flag'})).status,404);
assert.equal((await visit({...agent2,'X-Hotline-Admin':'1',cookie:'__Host-hotline_admin=invalid'},'/'+imported.id+'/0')).status,401);
console.log('OK: admin review of uploaded copies, attachments and invalid session handling.');

// Deletion must work across owners without exposing other users' templates or recycling IDs.
assert.doesNotMatch(dlg.innerHTML,/data-act="ticketSettings"/);
assert.doesNotMatch(readFileSync('tickets/view.html','utf8'),/data-act="ticketSettings"/);
click('templates');
assert.doesNotMatch(dlg.innerHTML,/data-act="ticketSettings"/);
assert.match(dlg.innerHTML,/Thêm mẫu/);
assert.match(dlg.innerHTML,/data-act="composeMail"/);
assert.match(dlg.innerHTML,/data-act="editTemplate"/);
dlg.close();
assert.doesNotMatch(nodes['#rows'].innerHTML,/data-act="deleteTicket"/);
assert.equal((await visit(agent1,'/'+raised.id,{version:2,action:'delete'})).status,403);
assert.equal((await visit(teamAdmin,'/'+raised.id,{version:1,action:'delete'})).status,409);
assert.equal((await visit(teamAdmin,'/'+tpl.id,{version:1,action:'delete'})).status,404);
const adminFetch=(url,opts)=>visit(teamAdmin,url.slice(api.length),opts.body?Object.fromEntries(opts.body):null);
const removalUI=await mount(el(),el(),true,adminFetch,true);
assert.match(nodes['#rows'].innerHTML,/data-act="deleteTicket"/);
removalUI.showTicket(removalUI.find(raised.id));
assert.match(dlg.innerHTML,/Xóa Ticket/);
click('deleteTicket');
assert.match(dlg.innerHTML,/CC-PR-000001/);
click('cancelDelete');
assert.match(dlg.innerHTML,/Mở lại Ticket/);
click('deleteTicket');
await click('confirmDelete');
assert.equal(removalUI.find(raised.id),undefined);
assert.equal((await visit(teamAdmin,'/'+raised.id+'/0')).status,404);
assert.equal((await visit(agent1,'/'+raised.id+'/0')).status,404);
assert.equal((await visit(teamAdmin,'/'+raised.id,{version:2,action:'delete'})).status,404);
assert.ok((await(await visit(agent1)).json()).every(row=>row.kind==='template'));
const replacement=await(await visit(agent1,'',{...form,department:'promotion'})).json();
assert.equal(replacement.serial,raised.serial+1);
console.log('OK: admin deletion, cancel, ownership, stale version, hidden attachments and reserved numbers.');

const initialSettings=(await(await visit(teamAdmin,'?fields=1')).json()).settings;
const setup=structuredClone(initialSettings);
setup.teams.push('Quality Team');
setup.departments[5][1]='Khuyến mãi';
setup.departments.push(['','Vận hành','','VH']);
setup.states.push('Chờ bổ sung');
setup.priorities.push('Khẩn');
setup.hours[1]=12;setup.hours.push(1);
setup.agents=['Agent A','Agent B'];setup.strictAgent=true;
setup.emails=['group@example.org'];setup.fileCount=1;setup.fileMB=1;
setup.hidden.teams=[1];
const postSettings=(data,user=teamAdmin)=>visit(user,'/settings',{settings:JSON.stringify(data)});
assert.equal((await postSettings(setup,agent1)).status,403);
assert.equal((await postSettings(setup,{...teamAdmin,origin:'https://wrong.invalid'})).status,403);
assert.equal((await postSettings({...setup,fileCount:9})).status,400);
assert.equal((await postSettings({...setup,teams:['A','a']})).status,400);
assert.equal((await postSettings({...setup,hidden:{...setup.hidden,states:[2]}})).status,400);
assert.equal((await postSettings({...setup,departments:[...setup.departments,['','Trùng','','HL']]})).status,400);
const posted=await postSettings(setup);assert.equal(posted.status,200);
const storedSetup=await posted.json();
assert.equal((await postSettings(setup)).status,409);
assert.equal(storedSetup.departments.at(-1)[0],'custom-vh');
assert.deepEqual((await(await visit(agent2,'?fields=1')).json()).settings,storedSetup);
const custom={...form,priority:3,team:2,department:'custom-vh'};
assert.equal((await visit(agent1,'',{...custom,name:'unlisted'})).status,400);
assert.equal((await visit(agent1,'',{...custom,status:3})).status,403);
assert.equal((await visit(agent1,'',{...custom,team:1})).status,400);
assert.equal((await visit(agent1,'',{...custom,attachment:new File([new Uint8Array(1048577)],'big.bin')})).status,400);
const extra=await(await visit(agent1,'',custom)).json();
assert.equal(extra.serial,1);
assert.equal(extra.responseHours,1);
const customStatus=await(await visit({...teamAdmin,'oai-authenticated-user-id':'manager'},'',{...custom,status:3})).json();
assert.equal(customStatus.status,3);
assert.equal((await(await visit(teamAdmin,'/'+customStatus.id,{action:'finish',version:1})).json()).status,2);
const oldEdit=await(await visit(agent1,'/'+replacement.id,{...form,department:'promotion',version:1})).json();
assert.equal(oldEdit.responseHours,8);
assert.equal((await(await visit(agent1,'',form)).json()).responseHours,12);
dlg.close();
const fieldUI=await mount(el(),el(),true,adminFetch,true);
assert.equal(fieldUI.code(fieldUI.find(extra.id)),'CC-VH-000001');
assert.equal(fieldUI.code(fieldUI.find(replacement.id)),'CC-PR-000002');
click('templates');
function checkTicketSettingsIcon(){
 const button=dlg.innerHTML.match(/<button [^>]*data-act="ticketSettings"[^>]*>.*?<\/button>/)?.[0];
 assert.match(button,/class="icon-tool edit"/);
 assert.match(button,/title="Quản lý trường Ticket"/);
 assert.match(button,/aria-label="Quản lý trường Ticket"/);
 assert.match(button,/><svg [^>]*aria-hidden="true".*<\/svg><\/button>$/)
}
checkTicketSettingsIcon();
dlg.close();
fieldUI.newTicket();
checkTicketSettingsIcon();
for(const value of ['Khuyến mãi','Vận hành','Quality Team','Chờ bổ sung','Khẩn','group@example.org','Agent B','Quản lý trường Ticket','Tối đa 1 tệp'])assert.ok(dlg.innerHTML.includes(value),value);
assert.doesNotMatch(dlg.innerHTML,/Outbound Team/);
assert.match(fieldUI.opt('team',1,true),/Outbound Team/);
console.log('OK: shared ticket settings, validation, permissions, lists, limits, numbering, deadlines and historical labels.');

// Exercise the option controls on each field, including saved workflow states.
dlg.close();
const mgr=nodes['#fieldManager'],managerParts={};
mgr.querySelector=s=>managerParts[s]??=el();
mgr.showModal=()=>{mgr.open=true};mgr.close=()=>{mgr.open=false};
nodes['#groupKey']=el({value:'states',focus(){}});
nodes['#choices']=el({querySelector:()=>field()});
const groupControl=nodes['#groupKey'],choices=nodes['#choices'];
function selectField(value){groupControl.value=value;groupControl.onchange()}
let editingOption;
function optionAction(change,i){
 const row={dataset:{i:String(i)},querySelector:()=>({focus(){},select(){editingOption=i}})};
 const button={dataset:{change},closest:()=>row};
 choices.onclick({target:{closest:()=>button}})
}
function optionLabel(i,value){
 choices.oninput({target:{value,dataset:{prop:'label'},closest:()=>({dataset:{i:String(i)}})}})
}
const commitOptions=()=>mgr.onsubmit({preventDefault(){}});
click('ticketSettings');
for(const key of ['agents','teams','departments','priorities','states','emails']){
 selectField(key);
 for(const action of ['edit','remove'])assert.equal(choices.innerHTML.split('data-change="'+action+'"').length-1,storedSetup[key].length,key+' '+action);
 optionAction('edit',0);assert.equal(editingOption,0);
 optionAction('remove',0);assert.match(choices.innerHTML,/Khôi phục/);
 optionAction('restore',0);assert.doesNotMatch(choices.innerHTML,/Khôi phục/)
}
selectField('states');
optionAction('add');optionAction('remove',4);
optionLabel(0,'');optionAction('remove',0);
optionAction('remove',1);optionAction('remove',2);
optionLabel(3,'Chờ kiểm tra');
selectField('teams');optionAction('remove',0);
selectField('priorities');optionAction('remove',1);
selectField('departments');optionAction('remove',5);
selectField('emails');optionAction('remove',0);
await commitOptions();
assert.equal(mgr.open,false);
const archived=(await(await visit(agent2,'?fields=1')).json()).settings;
assert.deepEqual(archived.removed,{teams:[0],departments:[5],priorities:[1],states:[0,1,2]});
assert.deepEqual(archived.emails,[]);
assert.equal(archived.states[0],storedSetup.states[0]);
assert.equal(archived.states[3],'Chờ kiểm tra');
assert.doesNotMatch(fieldUI.opt('status',0),/Chờ tiếp nhận|Đang xử lý|Đã đóng/);
assert.match(fieldUI.opt('status',0),/Chờ kiểm tra/);
assert.doesNotMatch(fieldUI.opt('dep',5),/Khuyến mãi/);
assert.equal(fieldUI.code(fieldUI.find(replacement.id)),'CC-PR-000002');
const autoDraft={...custom,status:''};
for(const patch of [{status:0},{team:0},{priority:1},{department:'promotion'}]){
 assert.equal((await visit(agent1,'',{...autoDraft,...patch})).status,400)
}
const autoTicket=await(await visit(agent1,'',autoDraft)).json();
assert.equal(autoTicket.status,0);
for(const [action,version,status] of [['start',1,1],['finish',2,2],['start',3,1]]){
 assert.equal((await(await visit(teamAdmin,'/'+autoTicket.id,{action,version})).json()).status,status)
}
assert.equal((await visit(agent1,'/'+replacement.id,{...form,department:'promotion',version:2})).status,200);
assert.equal((await postSettings({...archived,removed:{...archived.removed,teams:[0,2]}})).status,400);
assert.equal((await postSettings({...archived,removed:{...archived.removed,states:[-1]}})).status,400);
click('ticketSettings');selectField('states');optionAction('restore',0);await commitOptions();
assert.match(fieldUI.opt('status',0),/Chờ tiếp nhận/);
assert.doesNotMatch(fieldUI.opt('status',0),/Đang xử lý|Đã đóng/);
console.log('OK: option tools, clearing before delete, restoring, stable ticket references and automatic workflow.');

const withAddresses=(await(await visit(teamAdmin,'?fields=1')).json()).settings;
withAddresses.emails=['team@example.org','raise@example.org'];
const savedAddresses=await(await postSettings(withAddresses)).json();
const creatorUI=await mount(el(),el(),false,(url,opts)=>visit(agent1,url.slice(api.length),opts.body?Object.fromEntries(opts.body):null));
creatorUI.newTicket();
const listHTML=dlg.innerHTML.match(/<select id="creatorList"[^>]*>(.*?)<\/select>/)[1];
assert.match(listHTML,/team@example.org/);
assert.equal(listHTML.split('value="raise@example.org"').length,2);
assert.match(listHTML,/value="raise@example.org" selected/);
const chosenEmail={...custom,status:0,creatorFromList:1,creatorEmail:'team@example.org'};
const directed=await(await visit(agent1,'',chosenEmail)).json();
assert.equal(directed.creatorEmail,'team@example.org');
assert.equal((await visit(agent2,'/'+directed.id,{action:'flag',version:1})).status,404);
assert.equal((await visit(agent1,'',{...chosenEmail,creatorEmail:'not-listed@example.org'})).status,409);
const recipientUI=await mount(el(),el(),true,adminFetch,true);
const directedTicket=recipientUI.find(directed.id);
recipientUI.showTicket(directedTicket);
await recipientUI.updateSaved(directedTicket,'finish');
click('resolutionMail');
assert.match(dlg.innerHTML,/team@example.org/);
assert.doesNotMatch(dlg.innerHTML,/raise@example.org/);
assert.equal((await postSettings({...savedAddresses,emails:[]})).status,200);
assert.equal((await visit(agent1,'',chosenEmail)).status,409);
assert.equal((await(await visit(agent1)).json()).find(t=>t.id===directed.id).creatorEmail,'team@example.org');
console.log('OK: signed-in creator dropdown, persisted address, owner isolation, stale choices and Outlook recipient.');

// Use an isolated clock so edits and closing events have distinct timestamps.
{
 const realNow=Date.now;
 let clock=realNow();
 try{
  Date.now=()=>clock;
  const created=await(await request(api,{...form,closedAt:123})).json();
  assert.equal(created.closedAt,null);
  assert.match(controls.ticketTimes(created),/Chưa đóng/);
  let item=created;
  async function change(values){
   clock+=60000;
   const response=await request(api+'/'+item.id,{...values,version:item.version});
   assert.equal(response.status,200);
   item=await response.json();
   assert.equal(item.created,created.created);
   assert.equal(item.time,clock)
  }
  await change({action:'finish'});
  const firstClose=clock;
  assert.equal(item.closedAt,firstClose);
  await change({action:'flag'});
  await change({...form,status:2,closedAt:0});
  assert.equal(item.closedAt,firstClose);
  await change({action:'start'});
  assert.equal(item.closedAt,null);
  await change({...form,status:2});
  assert.equal(item.closedAt,clock);
  const restored=(await(await request(api)).json()).find(t=>t.id===item.id);
  assert.equal(restored.closedAt,clock);
  assert.equal(restored.created,created.created);
  assert.match(controls.ticketTimes({...restored,closedAt:undefined}),/Chưa ghi nhận/);
  const timeMarkup=controls.ticketTimes({created:Date.UTC(2026,11,19,16,59),time:Date.UTC(2026,11,20),closedAt:Date.UTC(2026,11,19,17,1),status:2});
  assert.ok(timeMarkup.includes('19/12/2026 · 23:59')&&timeMarkup.includes('20/12/2026 · 00:01'));
  const immediate=await(await request(api,{...form,status:2})).json();
  assert.equal(immediate.closedAt,immediate.created)
 }finally{Date.now=realNow}
}
console.log('OK: ticket timestamps, midnight in Vietnam, edits, flags, reopen, reclose and legacy display.');

// Shared custom fields are separate from workflow fields and bound to stable IDs.
{
 const current=(await(await visit(agent1,'?fields=1')).json()).settings;
 const defs=[
  {id:'cf_11111111',label:'Kênh',type:'dropdown',options:['Gọi','Chat'],required:true},
  {id:'cf_22222222',label:'Mã đơn',type:'short'},
  {id:'cf_33333333',label:'Ghi chú',type:'long'},
  {id:'cf_44444444',label:'Hướng dẫn',type:'fixed',value:'Theo quy trình'}
 ];
 const params={...current,customFields:defs,fixedFields:{agents:'Agent A',teams:2,departments:15,priorities:3}};
 for(const invalid of [{...defs[0],options:[]},{...defs[0],options:['A','a']},{...defs[0],type:'unknown'},{...defs[1],label:'Team'}]){
  assert.equal((await postSettings({...params,customFields:[invalid]})).status,400)
 }
 assert.equal((await postSettings(params,agent1)).status,403);
 const config=await postSettings(params);
 assert.equal(config.status,200);
 const saved=await config.json();
 assert.deepEqual((await(await visit(agent2,'?fields=1')).json()).settings.customFields,saved.customFields);
 const data={...custom,fieldRevision:saved.revision,cf_11111111:'Chat',cf_22222222:'M1',cf_33333333:'A\nB',cf_44444444:'Other'};
 for(const patch of [{name:'Agent B'},{priority:0},{department:'brand'},{cf_11111111:''},{cf_11111111:'Other'},{cf_22222222:'A\nB'},{cf_33333333:'x'.repeat(2001)},{fieldRevision:current.revision}]){
  assert.equal((await visit(agent1,'',{...data,...patch})).status,400)
 }
 const created=await visit(agent1,'',data);
 assert.equal(created.status,200);
 const item=await created.json();
 assert.deepEqual(item.answers.map(a=>a.value),['Chat','M1','A\nB','Theo quy trình']);
 const revised=await(await postSettings({...saved,customFields:[defs[0],{...defs[1],label:'Mã mới',type:'long'},{...defs[3],value:'Khác'}]})).json();
 const changed=await visit(agent1,'/'+item.id,{...data,fieldRevision:revised.revision,cf_22222222:'M2\nM3',version:item.version});
 assert.equal(changed.status,200);
 const read=(await(await visit(agent1)).json()).find(t=>t.id===item.id);
 assert.deepEqual(read.answers.map(a=>[a.label,a.value]),[['Kênh','Chat'],['Mã mới','M2\nM3'],['Hướng dẫn','Theo quy trình'],['Ghi chú','A\nB']]);
 console.log('OK: custom fields, fixed values, validation, permission, stale forms and historical answers.');
}

// Only the template author can update it. Editing and drafting a letter never create tickets.
{
 const before=(await(await visit(agent1)).json()).filter(r=>r.kind==='ticket').length;
 const edit={version:tpl.version,kind:'template',title:'Hỗ trợ đổi quà',subject:'Thư trả lời',body:'Xin chào',to:'demo@example.org',bcc:'bcc@example.org'};
 for(const role of [agent2,teamAdmin])assert.equal((await visit(role,'/'+tpl.id,edit)).status,404);
 const changed=await(await visit(agent1,'/'+tpl.id,edit)).json();
 assert.equal(changed.id,tpl.id);
 assert.equal(changed.version,tpl.version+1);
 assert.equal(changed.subject,edit.subject);
 assert.equal(changed.to,undefined);assert.equal(changed.bcc,undefined);
 assert.equal((await visit(agent1,'/'+tpl.id,edit)).status,409);
 const rows=await(await visit(agent1)).json();
 assert.equal(rows.filter(r=>r.kind==='ticket').length,before);
 assert.equal(rows.find(r=>r.id===tpl.id).title,edit.title);
 console.log('OK: private template editing, recipient isolation and concurrent updates.');
}
