function mountTickets(container,navigation,staff,ticketFetch,isLeader,header){
 'use strict';
 if(header){
  // Follow the sticky header when the title wraps or role-specific tools change.
  header.classList.add('ticket-header');
  const measureHeader=()=>container.style.setProperty('--ticket-header-height',header.offsetHeight+'px');
  measureHeader();
  new ResizeObserver(measureHeader).observe(header,{box:'border-box'});
 }
 /*TICKET_MODEL*/
 /*MAIL_TOOLS*/
 /*LOCAL_STORE*/
 const host=h('section',{'aria-label':'Call Center Ticket'});
 container.append(host);
 const root=host.attachShadow({mode:'open'});
 root.innerHTML=/*TICKET_HTML*/;
 // Reflect nested dialogs across the shadow boundary for the page scroll lock.
 root.addEventListener('toggle',event=>{
  if(event.target instanceof HTMLDialogElement)
   host.classList.toggle('ticket-layer-open',!!root.querySelector('dialog[open]'));
 },true);
 const $=s=>root.querySelector(s);
const paths={
x:'M6 6l12 12M6 18 18 6',
ticket:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v2m0 4v2m0 4v2',
flag:'M5 21V4c6-4 8 4 15 0v10c-7 4-9-4-15 0',
clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
work:'M20 8a9 9 0 0 0-15-2L3 9m0-5v5h5M4 16a9 9 0 0 0 15 2l2-3m0 5v-5h-5',
done:'M21 11v1a9 9 0 1 1-5-8M8 11l4 4 9-10',
search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
filter:'M3 7h4m5 0h9M3 17h10m5 0h3M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',

up:'M6 14l6-6 6 6',down:'M6 10l6 6 6-6',prev:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',
high:'M6 16l6-5 6 5M6 10l6-5 6 5',normal:'M6 10h12M6 15h12',low:'M6 8l6 5 6-5m-12 6 6 5 6-5',
clip:'M20 11l-8 8A6 6 0 1 1 4 11l8-8a4 4 0 0 1 6 6l-8 8a2 2 0 0 1-3-3l8-8',
send:'M22 2L2 10l8 4 4 8zM10 14 22 2',
};
const sharedIcons={trash:actionIcons.remove,plus:actionIcons.add,edit:actionIcons.edit,mail:actionIcons.mail,download:actionIcons.export,refresh:actionIcons.refresh};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(sharedIcons[k]||'<path d="'+paths[k]+'"/>')+'</svg>';
root.querySelectorAll('i[data-icon]').forEach(el=>{
 const svg=icon(el.dataset.icon);
 if(el.parentElement.classList.contains('icon-tool'))el.outerHTML=svg;
 else el.innerHTML=svg;
});
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");

const departments=ticketDepartments.map(([,name])=>name);
const agents=[],avatars=[['#daedff','#155898'],['#efe6ff','#7243ac'],['#d7f3eb','#137257'],['#ffeadb','#b35425'],['#ffe2ed','#a6326e']];
let settings=ticketDefaults();
const {states,priorities,teams}=settings;
const padNumber=n=>String(n).padStart(6,'0');
const code=t=>'CC-'+(ticketDepartments[t.dep]?.[3]||'NA')+'-'+padNumber(t.serial);
let tickets=[],scope='all',page=1,ascending=false,filters={},active,view;
const btn=(action,label,cl='btn',more='')=>'<button type="button" class="'+cl+'" data-act="'+action+'" '+more+'>'+label+'</button>';
const avatar=a=>{const color=avatars[a%avatars.length];return '<span class="avatar" style="--avbg:'+color[0]+';--av:'+color[1]+'">'+esc(agents[a].split(/\s+/).filter(Boolean).slice(-2).map(s=>s[0]).join(''))+'</span>'};
const state=s=>'<span class="status st'+(s>2?1:s)+'">'+esc(states[s])+'</span>';
const priority=p=>'<span class="priority"><span style="color:'+['#d74744','#d48a15','#219575'][p>2?1:p]+'">'+icon(['high','normal','low'][p>2?1:p])+'</span>'+esc(priorities[p])+'</span>';
const ticketClock=new Intl.DateTimeFormat('en-GB',{
 timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',
 hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const fmt=value=>ticketClock.format(value).replace(', ',' · ');
const closeLabel=t=>t.status!==2?'Chưa đóng':t.closedAt==null?'Chưa ghi nhận':fmt(t.closedAt);
function ticketTimes(t){
 return '<span class="ticketTimes" title="Cập nhật lần cuối · '+fmt(t.time)+'">'+
  '<span>Mở</span><span>'+fmt(t.created)+'</span>'+
  '<span>Đóng</span><span>'+closeLabel(t)+'</span></span>'
}
const hasMail=t=>Boolean(t.to||t.cc||t.bcc);
const departmentLabel=t=>departments[t.dep]||'Chưa chọn';
const subjectLabel=t=>t.subject||t.body.slice(0,80)||(t.files[0]||'Chưa có tiêu đề');
const match=(t,s)=>s==='all'||(s==='flag'&&t.flag)||s==='d'+t.dep;
const normal=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d');
const fields={status:['Trạng thái',states],dep:['Bộ phận',departments],agent:['Agent',agents],priority:['Ưu tiên',priorities],team:['Team',teams]};
function filtered(){
 const term=normal($('#q').value.trim());
 return tickets.filter(t=>match(t,scope)&&Object.keys(filters).every(k=>t[k]===filters[k])&&normal([code(t),'CSKH-'+padNumber(t.id),subjectLabel(t),t.to,t.cc,t.bcc,t.creatorEmail,t.name,departmentLabel(t),...(t.answers||[]).map(a=>a.value)].join(' ')).includes(term)).sort((a,b)=>(a.time-b.time)*(ascending?1:-1))
}
function chart(group,k){
 const counts=Array(7).fill(0);for(let t of group){const days=Math.floor((Date.now()-t.created)/86400000);if(days>=0&&days<7)counts[6-days]++}
 const pts=counts.map((v,i)=>[i*20,34-30*v/Math.max(1,...counts)]);
 let d='M'+pts[0].join(' ');for(let i=1;i<7;i++){let x=pts[i][0]-10;d+=' C'+x+' '+pts[i-1][1]+' '+x+' '+pts[i][1]+' '+pts[i].join(' ')}
 return '<svg class="chart" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="g'+k+'" x2="0" y2="1"><stop stop-color="var(--tone)" stop-opacity=".25"/><stop offset="1" stop-color="var(--tone)" stop-opacity="0"/></linearGradient></defs><path d="'+d+'L120 40H0Z" fill="url(#g'+k+')"/><path d="'+d+'" fill="none" stroke="var(--tone)" vector-effect="non-scaling-stroke" stroke-width="2"/></svg>'
}

const labels={all:staff?'Tất cả Ticket':'Ticket của tôi',flag:'Đã gắn cờ'};
navigation.classList.add('ticket-nav');
navigation.setAttribute('aria-label','Call Center Ticket · Bộ phận tiếp nhận');
const navItems=new Map();
function addScope(key,name,badge,color,abbr){
 const count=h('span',color?{class:'ticket-count department-count',style:'--dept:'+color,title:abbr}:{class:'ticket-count'});
 const button=h('button',{type:'button',class:'nv',title:name,onclick:()=>reset(key)},[badge,h('span',{text:name}),count]);
 navItems.set(key,{button,count,name});
 navigation.append(button)
}
addScope('all',labels.all,navIcon('<path d="'+paths.ticket+'"/>'));
addScope('flag',labels.flag,navIcon('<path d="'+paths.flag+'"/>'));
navigation.append(h('div',{class:'dept-heading',text:'Bộ phận tiếp nhận'}));
// Match by stable department ID, independent of display names edited by the Owner.
const departmentSymbols={
 brand:'star',cx:'heart',martech:'trend',it:'gear',sales:'cart',promotion:'gift',
 'customer-development':'contacts',accounting:'calc',legal:'book',communications:'mic',
 hr:'team','call-center-leader':'user',hotline:'headset','quality-assurance':'check',outbound:'phone'
};
function drawDepartments(){
 ticketDepartments.forEach(([id,name,color,abbr],i)=>{
 const existing=navItems.get('d'+i);
 if(existing){
  existing.name=name;existing.button.title=name;existing.button.children[1].textContent=name;
  return
 }
 const symbol=departmentSymbols[id]||'folder';
 addScope('d'+i,name,navIcon(iconLibrary.get(symbol)[1]),color,abbr)
 });
}
drawDepartments();
function deleteButton(t,compact=false){
 if(!isLeader)return '';
 const label='Xóa Ticket '+code(t);
 return btn('deleteTicket',icon('trash'),'icon-tool remove '+(compact?'deleteIcon':'deleteTicket'),
  'aria-label="'+label+'" title="'+label+'"')
}
function render(){
 for(const [key,{button,count,name}] of navItems){
  count.textContent=tickets.filter(t=>match(t,key)).length;
  button.hidden=key.startsWith('d')&&inactiveOption(settings,'departments',+key.slice(1))&&!Number(count.textContent)&&scope!==key;
  button.classList.toggle('on',scope===key);
  button.setAttribute('aria-pressed',String(scope===key));
  button.setAttribute('aria-label',name+' · '+count.textContent+' Ticket')
 }
 const scoped=tickets.filter(t=>match(t,scope));
 $('#stats').innerHTML=['Tổng Ticket',...states].map((label,k)=>{
 const group=scoped.filter(t=>!k||t.status===k-1);
 if(inactiveOption(settings,'states',k-1)&&!group.length)return '';
 const tone=k>3?2:k;
 return btn('stat','<span class="label"><span class="tile">'+icon(['ticket','clock','work','done'][tone])+'</span>'+esc(label)+'</span><strong>'+group.length+'</strong>'+chart(group,k),'stat'+(k&&filters.status===k-1?' chosen':''),'title="Số Ticket theo ngày tạo trong 7 ngày gần đây" data-k="'+(k-1)+'" style="--tone:'+['#1264b3','#d88a10','#7755cf','#0b956b'][tone]+';--tint:'+['#e3f1ff','#fff1d4','#efeaff','#dcf7ee'][tone]+'"')
 }).join('');
 const list=filtered(),pages=Math.max(1,Math.ceil(list.length/8));page=Math.min(page,pages);
 $('#heading').innerHTML=(scope==='all'?'Ticket đã lưu':labels[scope]||esc(departments[scope.slice(1)]))+' <small>'+list.length+'</small>';
 $('[data-act=export]').disabled=!list.length;
 $('#chips').innerHTML=Object.entries(filters).map(([k,v])=>btn('clear',fields[k][0]+' · '+esc(fields[k][1][v])+icon('x'),'chip','data-key="'+k+'"')).join('');
 $('#filter').innerHTML=icon('filter');$('#filter').classList.toggle('active',!!Object.keys(filters).length);
 $('#sort').innerHTML='Cập nhật '+icon(ascending?'up':'down');$('#sort').parentElement.setAttribute('aria-sort',ascending?'ascending':'descending');
 $('#rows').innerHTML=list.slice((page-1)*8,page*8).map(t=>'<tr data-id="'+t.id+'"><td>'+btn('flag',icon('flag'),'flag'+(t.flag?' marked':''),'aria-label="'+(t.flag?'Bỏ cờ':'Gắn cờ')+' '+code(t)+'" aria-pressed="'+Boolean(t.flag)+'"')+'</td><td>'+btn('detail',esc(subjectLabel(t)),'subject')+'<div class="code">'+code(t)+(t.files.length?icon('clip'):'')+'</div></td><td>' +esc(departmentLabel(t))+'</td><td><span class="person">'+(t.name?avatar(t.agent)+esc(t.name):'Chưa phân công')+'</span></td><td>'+priority(t.priority)+'</td><td>'+state(t.status)+'</td><td><span class="rowTime">'+ticketTimes(t)+deleteButton(t,true)+'</span></td></tr>').join('')||(!tickets.length?'<tr><td colspan="7"><div class="empty">'+(loadFailed?'<p>Chưa tải được Ticket.</p>'+btn('reload','Tải lại'):'<h3>Tạo Ticket đầu tiên</h3><p>Chọn mẫu email bên dưới hoặc nhấn Tạo Ticket.</p>'+quickTemplates())+'</div></td></tr>':'<tr><td colspan="7"><div class="empty"><p>Không tìm thấy Ticket phù hợp.</p>'+btn('all','Xóa bộ lọc')+'</div></td></tr>');
 const pg=(p,name,desc)=>btn('page',name,'page'+(page===p?' on':''),'data-page="'+p+'" aria-label="'+desc+'" '+(p<1||p>pages?'disabled':''));
 $('#pagination').innerHTML='<span>'+(list.length?'Hiển thị '+((page-1)*8+1)+'–'+Math.min(page*8,list.length)+' / '+list.length+' Ticket':'0 Ticket')+'</span>'+pg(page-1,icon('prev'),'Trang trước')+Array.from({length:pages},(_,i)=>i+1).filter(p=>Math.abs(page-p)<3).map(p=>pg(p,p,'Trang '+p)).join('')+pg(page+1,icon('next'),'Trang sau');
}

const dlg=$('#layer');
dlg.oncancel=e=>{if(working)e.preventDefault()};
function opt(k,value,all=false){
 const required=!all&&['team','dep','priority'].includes(k);
 return '<select name="'+k+'"'+(required?' required':'')+'>'+optionList(k,value,all)+'</select>'
}
function optionList(k,value,all=false){
 const first=all?'<option value="">Tất cả</option>':k==='dep'?'<option value="">Chọn bộ phận</option>':'';
 const key={dep:'departments',team:'teams',status:'states',priority:'priorities'}[k];
 const lock=all?null:settings.fixedFields?.[key];
 if(lock!=null){
  const id=editing?.[k]??lock;
  return '<option value="'+id+'" selected>'+esc(fields[k][1][id])+'</option>'
 }
 const auto=k==='status'&&!all&&!editing&&settings.removed.states.includes(0);
 return first+(auto?'<option value="">Tự động khi tạo Ticket</option>':'')+fields[k][1].map((x,i)=>{
  if(key&&inactiveOption(settings,key,i)){
   if(!all&&editing?.[k]!==i)return '';
   if(all&&settings.removed[key].includes(i)&&!tickets.some(t=>t[k]===i))return ''
  }
  return '<option value="'+i+'" '+(value===i?'selected':'')+'>'+esc(x)+'</option>'
 }).join('')
}
const field=(label,el,wide=false)=>'<label class="'+(wide?'wide':'')+'">'+label+el+'</label>';
const input=(k,v,type='text',extra='')=>'<input type="'+type+'" name="'+k+'" value="'+esc(v)+'" '+extra+'>';
const submit=(label,ico='')=>'<button class="primary" type="submit">'+(ico?icon(ico):'')+label+'</button>';
const cancel=btn('close','Hủy');
function layer(title,body,actions,mode){
 view=mode;dlg.className=mode;
 dlg.innerHTML='<header class="cap"><h2 id="layerTitle">'+title+'</h2>'+btn('close',icon('x'),'close','aria-label="Đóng"')+'</header><form><div class="inside">'+body+'</div>'+(actions?'<footer class="foot">'+actions+'</footer>':'')+'</form>';
 if(!dlg.open)dlg.showModal();dlg.querySelector('input:not([type=file]),textarea,select,.close')?.focus({preventScroll:true})
}
const detailPair=(k,v)=>'<div><small>'+k+'</small>'+v+'</div>';
let timer;
function notify(s){$('#feedback').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('#feedback').textContent='',3100)}
function reset(s='all'){scope=s;page=1;filters={};$('#q').value='';ascending=false;render()}
function download(){
 const list=filtered();
 if(!list.length)return notify('Không có Ticket để xuất.');
 const columns=new Map((settings.customFields||[]).map(f=>[f.id,f.label]));
 for(const t of list)for(const a of t.answers||[])if(!columns.has(a.id))columns.set(a.id,a.label);
 const values=[['Mã Ticket','Tiêu đề','Bộ phận','Agent','Team','Ưu tiên','Trạng thái','Cập nhật','Email nhận','CC','Nội dung','Ngày giờ mở','Ngày giờ đóng',...columns.values()],...list.map(t=>[code(t),t.subject,departments[t.dep]||'',t.name,teams[t.team],priorities[t.priority],states[t.status],fmt(t.time),t.to,t.cc,t.body,fmt(t.created),t.status===2&&t.closedAt!=null?fmt(t.closedAt):'',
  ...Array.from(columns.keys(),id=>t.answers?.find(a=>a.id===id)?.value||'')])];
 const str=values.map(row=>row.map(x=>'"'+(/^[\s]*[+=@-]/.test(x)?"'":"")+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+str],{type:'text/csv;charset=utf-8;'}));a.download='Ticket_CSKH.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('#q').oninput=()=>{page=1;render()};

root.addEventListener('click',e=>{
 const link=e.target.closest('.fileLink[download]');
 if(link){e.preventDefault();getFile(link);return}
 const b=e.target.closest('[data-act]'),row=e.target.closest('tr[data-id]'),t=row?tickets.find(x=>x.id===Number(row.dataset.id)):active;
 if(!b){if(row)showTicket(t);return}
 const d=b.dataset;
 if(['flag','start','reopen','finish'].includes(d.act)){updateSaved(t,d.act);return}
 switch(d.act){
 case 'ticketSettings':openTicketSettings();break;
 case 'reload':loadRecords();break;
 case 'refresh':loadFailed?loadRecords():refreshTickets(true);break;
 case 'legacy':showLegacy();break;
 case 'importLegacy':newTicket(null,'',false,legacyTickets[+d.index]);break;
 case 'blank':newTicket();break;
 case 'pick':newTicket(null,+d.index);break;
 case 'templates':showTemplates();break;
 case 'editTemplate':templateLayer(templates[d.index],false);break;
 case 'composeMail':templateLayer(templates[d.index],true);break;
 case 'removeTemplate':removeTemplate(+d.index);break;
 case 'peek':peek(b);break;
 case 'editTicket':newTicket(active);break;
 case 'addMail':newTicket(active,'',true);break;
 case 'newTemplate':$('.templateSave').hidden=!$('.templateSave').hidden;break;
 case 'storeTemplate':commitTicket(dlg.querySelector('form'),true);break;
 case 'resolutionMail':resolutionMail();break;
 case 'openMail':transfer(false);break;
 case 'webMail':transfer(true);break;
 case 'copyOne':copyOne(b);break;
 case 'shareFiles':shareAttachments(active,b);break;
 case 'stat':if(+d.k===-1){reset(scope);break}filters=filters.status===+d.k?{}:{status:+d.k};page=1;$('#q').value='';render();break;
 case 'page':page=+d.page;render();break;
 case 'sort':ascending=!ascending;page=1;render();break;
 case 'clear':delete filters[d.key];page=1;render();break;
 case 'all':reset();break;
 case 'close':dlg.close();break;
 case 'export':download();break;
 case 'filter':layer(icon('filter')+'Bộ lọc Ticket','<div class="fields">'+Object.keys(fields).filter(k=>k!=='dep'||!scope.startsWith('d')).map(k=>field(fields[k][0],opt(k,filters[k],true))).join('')+'</div>',btn('resetFilter','Xóa bộ lọc')+submit('Áp dụng'),'filter');break;
 case 'resetFilter':dlg.close();reset(scope);break;

 case 'deleteTicket':askDelete(t);break;
 case 'confirmDelete':return deleteTicket();
 case 'cancelDelete':showTicket(active);break;
 case 'detail':showTicket(t);break;
 }
});
dlg.onsubmit=e=>{
 e.preventDefault();
 const form=e.target;
 if(view==='editTemplate')return saveTemplate(form);
 if(view==='composeMail')return sendTemplate(form);
 if(view==='resolutionMail'){
  const {to,subject,body}=form.elements;
  const draft={to:to.value.trim(),subject:subject.value.trim(),body:body.value.trim()};
  if(!draft.to||!draft.subject||!draft.body)return errorMsg('Nhập địa chỉ người nhận, tiêu đề và nội dung email.');
  transfer(false,draft);
  return
 }
 const v=Object.fromEntries(new FormData(form));
 if(view==='draftTicket'){commitTicket(form);return}
 if(view==='filter'){filters={};for(let [k,x] of Object.entries(v))if(x!=='')filters[k]=+x;page=1;dlg.close();render()}

};
const baseTemplates=[
 {title:'Tiếp nhận yêu cầu',subject:'VitaDairy xác nhận đã tiếp nhận yêu cầu',body:'Kính chào Quý khách,\n\nBộ phận Chăm sóc khách hàng VitaDairy đã tiếp nhận yêu cầu của Quý khách. Chúng tôi sẽ kiểm tra và phản hồi trong thời gian sớm nhất.\n\nTrân trọng,\nCSKH VitaDairy'},
 {title:'Bổ sung thông tin',subject:'VitaDairy cần thêm thông tin để hỗ trợ Quý khách',body:'Kính chào Quý khách,\n\nĐể kiểm tra yêu cầu, kính nhờ Quý khách phản hồi email này kèm mã giao dịch và thời gian phát sinh sự việc.\n\nCảm ơn Quý khách đã phối hợp.\nCSKH VitaDairy'},
 {title:'Chuyển bộ phận xử lý',subject:'Đề nghị hỗ trợ xử lý yêu cầu khách hàng',body:'Chào Anh/Chị,\n\nNhờ Anh/Chị kiểm tra yêu cầu sau và phản hồi kết quả để CSKH thông tin đến khách hàng.\n\nNội dung cần hỗ trợ\n\nThời hạn phản hồi\n\nTrân trọng,\nCSKH VitaDairy'},
 {title:'Thông báo kết quả',subject:'VitaDairy phản hồi kết quả xử lý yêu cầu',body:'Kính chào Quý khách,\n\nVitaDairy xin thông tin kết quả xử lý yêu cầu của Quý khách như sau.\n\n\nNếu cần hỗ trợ thêm, Quý khách vui lòng phản hồi email này.\n\nTrân trọng,\nCSKH VitaDairy'}
];
let templates=baseTemplates,editing=null,working=false,loadFailed=false;
const ticketURL='/api/tickets';
let accountEmail='',legacyTickets=[],importing=null;
/*TICKET_SETTINGS*/
// Refresh other open tabs silently, without sending ticket content through the channel.
let channel,reading=false,mutation=0;
try{
 channel=new BroadcastChannel('vd-ticket-refresh-v1');
 channel.onmessage=refreshTickets
}catch{}
window.addEventListener('focus',refreshTickets);
async function refreshTickets(manual=false){
 if(reading||working||loadFailed||document.hidden||!host.isConnected)return;
 reading=true;
 const started=mutation;
 try{
  const {items,settings:latestSettings}=await records();
  if(started!==mutation)return;
  if(manual===true)notify('Đã cập nhật danh sách Ticket.');
  if(working||document.hidden)return;
  const changed=applySettings(latestSettings);
  const fresh=items.filter(t=>t.kind==='template');
  const stored=templates.filter(t=>t.id);
  if(fresh.length!==stored.length||fresh.some(t=>!stored.some(prev=>prev.id===t.id&&prev.version===t.version))){
   const picker=dlg.open&&view==='draftTicket'?$('#whichTemplate'):null;
   const selected=picker&&picker.value!==''?templates[+picker.value]:null;
   templates=baseTemplates.concat(fresh,templates.slice(baseTemplates.length).filter(t=>!t.id));
   if(picker){
    picker.innerHTML=optionsTemplates();
    const idx=templates.findIndex(t=>t===selected||t.id&&t.id===selected?.id);
    picker.value=idx<0?'':String(idx)
   }
   if(dlg.open&&view==='templates')showTemplates()
  }
  const current=new Map(tickets.map(t=>[t.id,t]));
  const rows=items.filter(t=>t.kind==='ticket');
  const visibleIds=new Set(rows.map(t=>t.id));
  const removed=[...current.keys()].filter(id=>!visibleIds.has(id));
  for(const id of removed)current.delete(id);
  const updates=rows.filter(t=>t.version>(current.get(t.id)?.version||0)||current.get(t.id)?.mine!==t.mine);
  if(!updates.length&&!removed.length&&!changed)return;
  for(const t of updates)current.set(t.id,savedTicket(t));
  tickets=[...current.values()].sort((a,b)=>b.time-a.time);
  render();
  if(dlg.open&&['savedTicket','deletePrompt','resolutionPrompt','resolutionMail'].includes(view)&&removed.includes(active?.id)){
   dlg.close();active=null;notify('Ticket này không còn trong danh sách.');return
  }
  if(dlg.open&&['resolutionPrompt','resolutionMail'].includes(view)){
   const latest=current.get(active.id);
   if(latest&&(latest.status!==2||code(latest)!==code(active)))showTicket(latest)
  }else if(dlg.open&&view==='savedTicket'&&(changed||updates.some(t=>t.id===active?.id))){
   const scroll=$('.inside').scrollTop;
   showTicket(current.get(active.id));
   $('.inside').scrollTop=scroll
  }
 }catch{if(manual===true)notify('Chưa cập nhật được danh sách Ticket.')}
 finally{reading=false}
}
async function records(id='',data){
 if(data?.has('dep')){
  data.set('department',ticketDepartments[data.get('dep')]?.[0]||'');
  data.delete('dep')
 }
 const r=await ticketFetch(ticketURL+(id?'/'+id:data?'':'?fields=1'),data?{method:'POST',body:data,headers:{'X-Ticket':'1'}}:{cache:'no-store',headers:{'X-Ticket':'open'}});
 if(r.ok&&!data)accountEmail=decodeURIComponent(r.headers.get('X-Ticket-Email')||'');
 const result=await r.json();if(!r.ok)throw Error(result.error||'Chưa thể lưu. Vui lòng thử lại.');
 return Array.isArray(result)?{items:result}:result
}
function savedTicket(t){
 let agent=agents.indexOf(t.name);
 if(t.name&&agent<0){agents.push(t.name);agent=agents.length-1}
 return {...t,agent}
}

async function loadRecords(){
 try{
  const {items,settings:config}=await records();applySettings(config);tickets=items.filter(x=>x.kind==='ticket').map(savedTicket);
  const local=await legacyRecords().catch(()=>[]);
  legacyTickets=local.filter(x=>x.kind==='ticket');
  $('#legacy').hidden=!legacyTickets.length;
  templates=baseTemplates.concat(items.filter(x=>x.kind==='template'),local.filter(x=>x.kind==='template').map(x=>({title:x.title+' · Trên máy',subject:x.subject,body:x.body})));
  loadFailed=false
 }catch{loadFailed=true}
 reset(scope);$('#compose').disabled=$('#templates').disabled=loadFailed;
 $('#storage').textContent=loadFailed?'Chưa tải được Ticket.':isLeader?'Owner · Tất cả Ticket':staff?'Admin · Tất cả Ticket':'Ticket của tôi · Owner duyệt và xử lý'
}
function errorMsg(s){
 const el=$('#formError');if(!el)return notify(s);
 el.hidden=false;el.textContent=s;el.scrollIntoView({block:'nearest'})
}
function optionsTemplates(){
 return '<option value="">Thư trống</option>'+templates.map((t,i)=>'<option value="'+i+'">'+esc(t.title)+'</option>').join('')
}
const hotlineMailbox='hotlinecrm@vitadairy.com.vn';
const recipientKeys=['to','cc','bcc'];
function recipientField(label,key,value){
 const id='recipient-'+key;
 return '<div class="recipientField'+(key==='to'?' wide':'')+'"><label for="'+id+'">'+label+'</label>'+
  '<div class="recipientBox">'+input(key,value,'text','id="'+id+'" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="'+id+'-list" autocomplete="off" inputmode="email" spellcheck="false" maxlength="1000" placeholder="Chọn hoặc nhập email"')+
  '<button type="button" class="addressToggle" tabindex="-1" id="'+id+'-toggle" aria-label="Chọn địa chỉ cho '+label+'" aria-controls="'+id+'-list" aria-expanded="false">'+icon('down')+'</button>'+
  '<div class="addressOptions" role="listbox" aria-label="'+label+'" id="'+id+'-list" hidden></div></div></div>'
}
// Only use addresses from the currently loaded mailbox. Keep BCC-only contacts private.
function recipientBook(rows,key,dept){
 const book=new Map();
 function add(address,group){
  const id=address.toLowerCase();
  if(!book.has(id))book.set(id,{address,groups:new Set()});
  if(group)book.get(id).groups.add(group)
 }
 const keys=key==='bcc'?recipientKeys:['to','cc'];
 for(const row of rows){
  if(row.mine===false)continue;
  for(const k of keys)for(const address of mailTools.addresses(row[k]))add(address,departments[row.dep])
 }
 add(hotlineMailbox,'Hotline');
 const preferred=departments[dept];
 return [...book.values()].map(({address,groups})=>{
  const related=groups.has(preferred);
  const label=related?preferred:[...groups][0]||'Đã sử dụng';
  return {address,related,label,search:normal([address,...groups].join(' '))}
 }).sort((a,b)=>Number(b.related)-Number(a.related))
}
function bindRecipients(f,checkDuplicates){
 for(const key of recipientKeys){
  const box=f[key],id='recipient-'+key,list=$('#'+id+'-list'),toggle=$('#'+id+'-toggle');
  let book,options=[],selected=-1;
  function expanded(open){
   list.hidden=!open;
   box.setAttribute('aria-expanded',String(open));
   toggle.setAttribute('aria-expanded',String(open));
   box.removeAttribute('aria-activedescendant');
   selected=-1
  }
  function show(filter){
   if(!book)book=recipientBook(tickets,key,f.dep?.value);
   const value=box.value,pos=box.selectionStart??value.length;
   const start=Math.max(value.lastIndexOf(',',pos-1),value.lastIndexOf(';',pos-1))+1;
   const end=start+value.slice(start).split(/[,;]/,1)[0].length;
   const token=value.slice(start,end).trim();
   const complete=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(token);
   const query=filter?normal(token):'';
   const used=new Set(recipientKeys.flatMap(k=>mailTools.addresses(f[k].value)).map(a=>a.toLowerCase()));
   options=[];
   for(const item of book){
    if(used.has(item.address.toLowerCase())||!item.search.includes(query))continue;
    const next=complete&&!filter?[...mailTools.addresses(value),item.address].join('; '):
     value.slice(0,start)+(start?' ':'')+item.address+value.slice(end);
    if(next.length<=1000)options.push({...item,next})
   }
   list.innerHTML=options.map(({address,label},i)=>'<div id="'+id+'-choice-'+i+'" role="option" aria-selected="false" data-choice="'+i+'">'+esc(address)+'<small>'+esc(label)+'</small></div>').join('');
   if(!options.length){
    if(filter){expanded(false);return}
    list.innerHTML='<div class="note">Chưa có gợi ý khác. Bạn có thể nhập email mới.</div>'
   }
   list.scrollTop=0;
   expanded(true)
  }
  function choose(i){
   if(!options[i])return;
   box.value=options[i].next;
   expanded(false);
   box.focus({preventScroll:true});
   checkDuplicates()
  }
  box.onfocus=()=>{book=null};
  box.onclick=()=>show(false);
  box.oninput=()=>{checkDuplicates();show(true)};
  box.onblur=()=>expanded(false);
  toggle.onmousedown=list.onmousedown=e=>e.preventDefault();
  toggle.onclick=()=>{
   if(!list.hidden){expanded(false);return}
   box.focus({preventScroll:true});show(false)
  };
  list.onclick=e=>{
   const option=e.target.closest('[data-choice]');
   if(option)choose(+option.dataset.choice)
  };
  box.onkeydown=e=>{
   if(e.isComposing)return;
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    if(list.hidden)show(false);
    if(!options.length)return;
    if(selected>=0)list.children[selected].setAttribute('aria-selected','false');
    selected=e.key==='ArrowDown'?(selected+1)%options.length:(selected<=0?options.length:selected)-1;
    const item=list.children[selected];
    item.setAttribute('aria-selected','true');
    box.setAttribute('aria-activedescendant',item.id);
    item.scrollIntoView({block:'nearest'})
   }else if(!list.hidden&&(e.key==='Escape'||e.key==='Enter')){
    e.preventDefault();e.stopPropagation();
    if(e.key==='Enter'&&selected>=0)choose(selected);else expanded(false)
   }
  }
 }
}
function extraControls(prior={}){
 const saved=new Map((editing?.answers||[]).map(a=>[a.id,a]));
 return input('fieldRevision',settings.revision,'hidden')+(settings.customFields||[]).map(f=>{
  const old=saved.get(f.id),value=prior[f.id]??old?.value??'';
  const label=esc(f.label)+(f.required?' *':''),required=f.required?' required':'';
  if(f.type==='fixed'){
   const fixed=old?.type==='fixed'?old.value:f.value;
   return field(label,'<textarea readonly rows="2" name="'+f.id+'">'+esc(fixed)+'</textarea>',true)
  }
  if(f.type==='dropdown'){
   const options=[...f.options];
   if(value&&value===old?.value&&!options.includes(value))options.push(value);
   return field(label,'<select name="'+f.id+'"'+required+'><option value="">Chọn…</option>'+options.map(v=>
    '<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select>')
  }
  if(f.type==='long')return field(label,'<textarea name="'+f.id+'" rows="3" maxlength="2000"'+required+'>'+esc(value)+'</textarea>',true);
  return field(label,input(f.id,value,'text','maxlength="255"'+required))
 }).join('')
}
function extraDetails(answers){
 return (answers||[]).map(a=>detailPair(esc(a.label),'<span class="extraValue">'+esc(a.value||'—')+'</span>')).join('')
}
function newTicket(t=null,choice='',focusMail=false,source=null){
 editing=t;importing=source;
 const d=t||source||{},dep=d.dep??(scope.startsWith('d')?+scope.slice(1):filters.dep);
 const html='<div class="fields draftFields">'+
 '<div class="wide inline between sectionTitle"><strong>Thông tin Ticket</strong>'+
 fieldManagerButton()+'</div>'+
 '<small class="wide note">'+(source?'Bản sao mới · Admin có thể xem':'Người tạo và Admin có thể xem')+' · * Bắt buộc</small>'+
 field('Email người tạo *','<span class="stack" id="creatorControl">'+creatorControl(d.creatorEmail||accountEmail)+'</span>',true)+
 field('Agent *','<span id="agentInput">'+agentControl(d.name||'')+'</span>')+
 field('Team *',opt('team',d.team??0))+field('Bộ phận tiếp nhận *',opt('dep',dep))+field('Mức độ ưu tiên *',opt('priority',d.priority??1))+
 (isLeader?field('Trạng thái',opt('status',d.status??0)):'<div class="stack">Trạng thái<span id="agentStatus">'+state(t?.status??0)+'</span>'+input('status',t?.status??(settings.removed.states.includes(0)?'':0),'hidden')+'</div>')+
 '<div class="stack">Hạn phản hồi<span class="note" id="due"></span></div>'+
 '<div id="ticketExtras">'+extraControls()+'</div>'+
 field('Tiêu đề Ticket *',input('subject',d.subject,'text','required maxlength="150" placeholder="Nhập tiêu đề Ticket"'),true)+
 field('Nội dung *','<textarea name="body" rows="4" required maxlength="5000" placeholder="Nhập nội dung Ticket…">'+esc(d.body)+'</textarea>',true)+
 field('Đính kèm',input('attachment','','file','multiple')+'<small id="fileLimits" class="note">'+fileLimits()+'</small>',true)+
 (d.files?.length?'<label class="wide"><span><input type="checkbox" name="clearFiles" value="1"> Bỏ tệp cũ khi lưu · '+esc(d.files.join(', '))+'</span></label>':'')+
 '<details class="wide recipients"'+(focusMail||choice!==''||hasMail(d)?' open':'')+'><summary>Gửi email (tùy chọn)</summary><div class="fields">'+
 '<small class="wide note">Outlook dùng tiêu đề và nội dung Ticket. Lưu Ticket không tự gửi email.</small>'+
 '<div class="wide templateLine"><label>Mẫu email<select id="whichTemplate">'+optionsTemplates()+'</select></label>'+btn('newTemplate',icon('plus')+'Lưu mẫu')+'</div>'+
 '<div class="wide templateSave" hidden>'+input('title','','text','placeholder="Tên mẫu mới" aria-label="Tên mẫu mới" maxlength="70"')+btn('storeTemplate','Lưu tiêu đề và nội dung')+'</div>'+
 recipientField('Email người nhận','to',d.to)+recipientField('CC','cc',d.cc)+recipientField('BCC','bcc',d.bcc)+'<div id="dupAlert" class="wide recipWarning" role="status" hidden></div>'+
 '<small class="note wide">Tìm theo email, tên bộ phận hoặc nhập địa chỉ mới. Dùng dấu phẩy hoặc chấm phẩy để thêm nhiều địa chỉ.</small>'+
 '</div></details></div>'+
 '<div id="ticketProof" hidden></div><p class="notice" id="formError" role="alert" hidden></p>';
 layer(icon('ticket')+(t?'Chỉnh sửa '+code(t):'Tạo Ticket'),html,cancel+btn('peek','Xem trước')+submit(source?'Gửi Admin':'Lưu Ticket','ticket'),'draftTicket');
 const form=dlg.querySelector('form'),f=form.elements;
 form.addEventListener('invalid',()=>{if(!$('#ticketProof').hidden)peek(form.querySelector('[data-act=peek]'))},true);
 const checkDuplicates=()=>{
  const warning=duplicateNote({to:f.to.value,cc:f.cc.value,bcc:f.bcc.value});
  $('#dupAlert').textContent=warning;$('#dupAlert').hidden=!warning
 };
 bindCreatorControl();
 bindRecipients(f,checkDuplicates);
 checkDuplicates();
 function setTemplate(i){
  if(i==='')return;
  const item=templates[i];f.subject.value=item.subject;f.body.value=item.body
 }
 $('#whichTemplate').onchange=e=>{
  if((f.subject.value||f.body.value)&&!confirm('Thay tiêu đề và nội dung bằng mẫu đã chọn?')){e.target.value='';return}
  if(!e.target.value){f.subject.value='';f.body.value=''}else setTemplate(e.target.value)
 };
 if(choice!==''){$('#whichTemplate').value=choice;setTemplate(choice)}
 (f.priority.onchange=()=>{const h=responseHours(settings,t,+f.priority.value);$('#due').textContent=h+' giờ · '+fmt((t?.created||Date.now())+h*3600000)})();
 if(focusMail)f.to.focus();
 else form.querySelector('[name="creatorEmail"]:invalid,[name="name"],[name="subject"]').focus({preventScroll:true})
}
function duplicateNote(ticket){
 const overlaps=mailTools.overlap(ticket);
 if(!overlaps.length)return '';
 return 'Trùng địa chỉ ở '+overlaps.join(', ')+'. Outlook có thể gộp người nhận.'+(overlaps.some(p=>p.includes('BCC'))?' Muốn ẩn địa chỉ, chỉ giữ địa chỉ đó trong BCC.':'')
}
function envelope(t){
 const entries=[['to','To'],['cc','CC'],['bcc','BCC'],['subject','Tiêu đề'],['body','Nội dung']];
 const warning=duplicateNote(t);
 return (warning?'<div class="recipWarning">'+esc(warning)+'</div>':'')+
 entries.filter(([key])=>t[key]||key==='subject'||key==='body').map(([key,label])=>'<div class="mailField"><strong>'+label+'</strong><div class="fieldValue">'+(t[key]?esc(t[key]):'<span class="note">Để trống</span>')+'</div>'+
 (t[key]?btn('copyOne','<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h1"/></svg>','copyOne','data-field="'+key+'" title="Sao chép '+label+'" aria-label="Sao chép '+label+'"'):'')+'</div>').join('')
}
async function copyOne(b){
 const k=b.dataset.field;
 const value=view==='draftTicket'?dlg.querySelector('form').elements[k].value:active[k];
 try{
  await navigator.clipboard.writeText(['to','cc','bcc'].includes(k)?mailTools.addresses(value).join('; '):value);
  const before=b.innerHTML;b.innerHTML=icon('done');b.disabled=true;
  setTimeout(()=>{b.innerHTML=before;b.disabled=false},1600)
 }catch{
  const selection=window.getSelection();
  selection.selectAllChildren(b.parentElement.querySelector('.fieldValue'));
  errorMsg('Đã chọn nội dung. Nhấn Ctrl + C để sao chép.')
 }
}
function peek(button){
 const proof=$('#ticketProof'),form=dlg.querySelector('form');
 const show=proof.hidden;
 if(show){
  const data=new FormData(form),v=Object.fromEntries(data);
  const names=[...(v.clearFiles?[]:(editing||importing)?.files||[]),...data.getAll('attachment').map(f=>f.name).filter(Boolean)];
  const details='<div class="info">'+detailPair('Email người tạo',esc(v.creatorEmail||'—'))+
   detailPair('Agent',esc(v.name||'—'))+detailPair('Team',esc(teams[v.team]))+
   detailPair('Bộ phận tiếp nhận',esc(departments[v.dep]||'—'))+detailPair('Mức độ ưu tiên',priority(+v.priority))+
   detailPair('Trạng thái',state(+v.status))+detailPair('Hạn phản hồi',esc($('#due').textContent))+
   extraDetails((settings.customFields||[]).map(f=>({label:f.label,value:v[f.id]})))+'</div>';
  proof.innerHTML=details+envelope(v)+names.map(name=>'<div class="fileLink">'+icon('clip')+' '+esc(name)+'</div>').join('')
 }
 proof.hidden=!show;$('.draftFields').hidden=show;button.textContent=show?'Chỉnh sửa':'Xem trước';$('.inside').scrollTop=0
}
async function commitTicket(form,template=false){
 if(working)return;
 const data=new FormData(form);
 if(template){
  if(!data.get('title').trim()||!data.get('subject').trim()||!data.get('body').trim())return errorMsg('Cần tên mẫu, tiêu đề và nội dung.');
  for(const key of [...data.keys()])if(!['title','subject','body'].includes(key))data.delete(key);
  data.set('kind','template')
 }else{
  if(editing)data.set('version',editing.version);
  if(accountEmail&&data.get('creatorEmail')!==accountEmail)data.set('creatorFromList','1')
 }
 working=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);$('.close').disabled=true;
 try{
  if(!template&&importing){
   data.set('legacyKey',legacyKey(importing));
   if(!data.has('clearFiles'))for(const file of importing.originalFiles)data.append('attachment',file,file.name)
  }
  const result=await records(template?'':editing?.id,data);
  if(template){
   mutation++;channel?.postMessage('refresh');templates.push(result);$('#whichTemplate').innerHTML=optionsTemplates();$('#whichTemplate').value=templates.length-1;$('.templateSave').hidden=true;form.elements.title.value='';errorMsg('Đã lưu mẫu. Mẫu chỉ chứa tiêu đề và nội dung.');return
  }
  mutation++;
  const ticket=savedTicket(result);
  tickets=[ticket,...tickets.filter(x=>x.id!==ticket.id)];if(scope.startsWith('d'))scope=ticket.dep<0?'all':'d'+ticket.dep;reset(scope);showAfterSave(ticket,editing?.status,true);channel?.postMessage('refresh')
 }catch(err){
  if(!$('#ticketProof').hidden)peek(form.querySelector('[data-act=peek]'));
  if(/email người nhận/i.test(err.message))$('.recipients').open=true;
  errorMsg(err.message)
 }
 finally{working=false;form.querySelectorAll('button').forEach(b=>b.disabled=false);$('.close').disabled=false}
}
function showAfterSave(t,previousStatus,justSaved=false){
 if(!isLeader||t.status!==2||previousStatus===2)return showTicket(t,justSaved);
 active=t;
 layer(icon('done')+'Thông Báo',
  '<p class="notice">Bạn có muốn gửi email báo cho người tạo Ticket <strong>#'+code(t)+'</strong> rằng yêu cầu đã được xử lý không?</p>',
  btn('close','Không')+btn('resolutionMail',icon('mail')+'Có','primary'),'resolutionPrompt');
 dlg.querySelector('button[data-act="resolutionMail"]').focus({preventScroll:true})
}
function resolutionMail(){
 if(!isLeader||active?.status!==2)return;
 const message='Ticket #'+code(active)+' của '+(active.name?.trim()||'bạn')+' đã được xử lý.';
 const html='<div class="fields">'+
  field('Email người nhận',input('to',active.creatorEmail||hotlineMailbox,'email','required maxlength="254" autocomplete="off"'),true)+
  field('Tiêu đề',input('subject','Ticket Status','text','required maxlength="150"'),true)+
  field('Nội dung','<textarea name="body" rows="4" required maxlength="5000">'+esc(message)+'</textarea>',true)+
  '<small class="note wide">'+(active.creatorEmail?'Kiểm tra địa chỉ người tạo':'Chưa có email người tạo. Hãy kiểm tra địa chỉ mặc định')+' rồi nhấn Gửi trong Outlook.</small></div>'+
  '<p class="notice" id="formError" role="status" hidden></p>';
 layer(icon('mail')+'Thông báo đã xử lý Ticket',html,
  btn('close','Đóng')+submit('Thông Báo','mail'),'resolutionMail');
 dlg.querySelector('input[name="to"]').focus({preventScroll:true})
}
function ticketActions(){
 const edit=active.mine===false||(!isLeader&&active.status===2)?'':btn('editTicket',icon('edit'),'icon-tool edit','title="Chỉnh sửa" aria-label="Chỉnh sửa"');
 const outlook=btn('openMail',icon('mail')+'Chuyển sang Outlook','primary');
 return deleteButton(active)+edit+outlook
}
const manualFiles='Nhấn tên tệp để lưu, sau đó kéo tệp từ thư mục Tải xuống vào thư Outlook.';
function attachmentPanel(t){
 if(!t.files.length)return '';
 const links=t.files.map((f,i)=>'<a class="fileLink" download href="/api/tickets/'+t.id+'/'+i+'?version='+t.version+'">'+icon('clip')+'<span>'+esc(f)+'</span></a>').join('');
 const supported=typeof navigator.share==='function'&&typeof navigator.canShare==='function';
 const hint=supported?'Chọn Outlook trong bảng chia sẻ rồi nhập To, CC và BCC. Nếu dùng nút Chuyển sang Outlook, bạn cần tự đính kèm tệp.':manualFiles;
 return '<section class="attachments"><div class="fileRow"><b>Tệp đính kèm ('+t.files.length+')</b>'+
 btn('shareFiles',icon('send')+'Chuyển kèm tệp')+'</div>'+links+'<div class="fileHint" role="status">'+hint+'</div></section>'
}
function showTicket(t,justSaved=false){
 active=t;const h=responseHours(settings,t,t.priority),links=mailTools.link(t);
 const details='<div class="inline between">'+state(t.status)+priority(t.priority)+'</div>'+
 '<div class="info">'+detailPair('Agent · Team',esc(t.name||'Chưa phân công')+' · '+esc(teams[t.team]))+detailPair('Bộ phận',esc(departmentLabel(t)))+detailPair('Email người tạo',esc(t.creatorEmail||'Chưa có'))+detailPair('Ngày giờ mở',fmt(t.created))+detailPair('Ngày giờ đóng',closeLabel(t))+detailPair('Cập nhật lần cuối',fmt(t.time))+detailPair('Hạn phản hồi · '+h+' giờ',fmt(t.created+h*3600000))+extraDetails(t.answers)+'</div>';
 const notice=justSaved?'<p class="confirmed" role="status">Đã lưu Ticket.</p>':'';
 const addMail=t.mine!==false&&(isLeader||t.status!==2)&&!hasMail(t)?btn('addMail',icon('plus')+'Thêm email'):'';
 const ping=isLeader&&t.status===2?btn('resolutionMail',icon('mail')+'Báo đã xử lý'):'';
 const transfer=notice+'<div class="mail">'+envelope(t)+attachmentPanel(t)+'</div>'+
 '<div class="detail-tools">'+ping+addMail+btn('webMail','Gửi Outlook')+'</div>'+
 (links.long?'<p class="notice">Thư dài có thể bị cắt. Nếu thiếu, hãy sao chép nội dung từ Ticket và dán vào Outlook.</p>':'')+
 '<p class="notice" id="formError" hidden></p>'+
 (isLeader?'<div class="detail-tools">'+
 (t.status===0?btn('start','Duyệt / Tiếp nhận'):'')+btn(t.status===2?'reopen':'finish',t.status===2?'Mở lại Ticket':'Đóng Ticket')+'</div>':'');
 layer(icon('ticket')+code(t),details+transfer,ticketActions(),'savedTicket')
}
// Keep loaded files only for the lifetime of the button in this ticket view.
const readyFiles=new WeakMap();
async function shareAttachments(t,button){
 const hint=button.closest('.attachments').querySelector('.fileHint');
 const current=()=>dlg.open&&button.isConnected&&active===t;
 if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'){
  hint.textContent='Trình duyệt này không hỗ trợ chia sẻ trực tiếp. '+manualFiles;
  return
 }
 button.disabled=true;
 try{
  let files=readyFiles.get(button);
  if(!files){
   files=await mailTools.readFiles(t,ticketFile,(i,n)=>{hint.textContent='Đang chuẩn bị tệp '+i+'/'+n+'…'});
   if(!current())return;
   if(!mailTools.canShareFiles(navigator,files)){
    hint.textContent='Thiết bị không hỗ trợ chia sẻ bộ tệp này. '+manualFiles;
    return
   }
   // Slow downloads may outlast the browser's transient user activation.
   if(navigator.userActivation?.isActive===false){
    readyFiles.set(button,files);
    hint.textContent='Đã chuẩn bị đủ '+files.length+' tệp. Nhấn Chuyển kèm tệp lần nữa để chọn Outlook.';
    return
   }
  }
  readyFiles.delete(button);
  hint.textContent='Chọn Outlook trong bảng chia sẻ. Bạn cần điền người nhận trong Outlook.';
  await mailTools.shareTicket(navigator,t,files);
  if(current())hint.textContent='Kiểm tra tệp, tiêu đề và nội dung trong Outlook. Điền To, CC và BCC trước khi gửi.'
 }catch(err){
  if(!current())return;
  if(err.name==='AbortError')hint.textContent='Đã hủy chia sẻ. Ticket vẫn được giữ nguyên.';
  else hint.textContent=(err.name==='Error'?err.message:'Không thể chuyển tệp trực tiếp.')+' '+manualFiles
 }finally{button.disabled=false}
}
function transfer(web,mail=active){
 const {url,long}=mailTools.link(mail,web);
 const note=mail.files?.length?'Thư mở bằng liên kết chưa có tệp. '+manualFiles+' ':'';
 if(long)errorMsg(note+'Kiểm tra phần cuối thư và sao chép nội dung nếu thiếu.');
 else if(view==='resolutionMail')$('#formError').hidden=true;
 else errorMsg(note+'Kiểm tra To, CC và BCC trong Outlook trước khi gửi.');
 if(web)window.open(url,'_blank','noopener,noreferrer');else window.location.href=url
}
function askDelete(t){
 if(!isLeader||working||!t)return;
 const fromDetail=dlg.open&&view==='savedTicket';
 active=t;
 layer(icon('trash')+'Xóa Ticket',
  '<p>Bạn muốn xóa Ticket <strong>#'+code(t)+'</strong>?</p>'+
  '<p class="deleteSubject">'+esc(subjectLabel(t))+'</p>'+
  '<p class="note">Ticket và tệp đính kèm sẽ bị xóa. Bạn không thể hoàn tác thao tác này.</p>'+
  '<p class="notice" id="formError" role="alert" hidden></p>',
  btn(fromDetail?'cancelDelete':'close','Hủy')+btn('confirmDelete',icon('trash')+'Xóa Ticket','primary confirmDelete'),'deletePrompt');
 dlg.querySelector('.foot .btn').focus({preventScroll:true})
}
async function deleteTicket(){
 if(!isLeader||working||!dlg.open||view!=='deletePrompt'||!active)return;
 const t=active;
 const data=new FormData();data.set('action','delete');data.set('version',t.version);
 working=true;dlg.inert=true;
 try{
  const result=await records(t.id,data);
  if(result.removed!==t.id)throw Error('Chưa thể xóa Ticket.');
  mutation++;
  tickets=tickets.filter(item=>item.id!==t.id);
  dlg.close();active=null;
  render();notify(result.warning||'Đã xóa Ticket #'+code(t)+'.');
  channel?.postMessage('refresh')
 }catch(e){
  errorMsg(e.message)
 }finally{working=false;dlg.inert=false}
}
async function updateSaved(t,action){
 if(working||(!isLeader&&action!=='flag'))return;
 const data=new FormData();data.set('version',t.version);data.set('action',action==='reopen'?'start':action);
 working=true;
 try{
  const previousStatus=t.status;
  const result=savedTicket(await records(t.id,data));mutation++;Object.assign(t,result);
  render();if(view==='savedTicket'&&dlg.open&&active?.id===t.id)showAfterSave(t,previousStatus);channel?.postMessage('refresh')
 }catch(e){if(dlg.open)errorMsg(e.message);else notify(e.message)}
 finally{working=false}
}
function fieldManagerButton(){
 return isLeader?btn('ticketSettings',icon('edit'),'icon-tool edit',
  'title="Quản lý trường Ticket" aria-label="Quản lý trường Ticket"'):''
}
const mailNotice='<p class="notice" role="status" id="formError" hidden></p>';
function showTemplates(message=''){
 const rows=templates.map((item,i)=>{
  const index='data-index="'+i+'"';
  const tool=(act,key,label)=>btn(act,icon(key),'icon-tool '+(key==='trash'?'remove':key),
    index+' title="'+label+'" aria-label="'+label+' · '+esc(item.title)+'"');
  return '<div class="pickRow">'+btn('composeMail','<strong>'+esc(item.title)+'</strong><small class="note">'+esc(item.subject)+'</small>','pick',index)+
   '<div class="templateTools">'+tool('composeMail','send','Gửi email')+tool('editTemplate','edit','Chỉnh sửa mẫu')+
   tool('pick','ticket','Tạo Ticket từ mẫu')+(item.id?tool('removeTemplate','trash','Xóa mẫu'):'')+'</div></div>'
 });
 const group=(title,items)=>items.length?'<h3>'+title+'</h3>'+items.join(''):'';
 layer(icon('mail')+'Mẫu email',
  '<div class="templateBar"><span class="note">Chọn mẫu để soạn email hoặc dùng biểu tượng Ticket để tạo Ticket.</span>'+fieldManagerButton()+'</div>'+
  (message?'<p class="confirmed" role="status">'+esc(message)+'</p>':'')+
  group('Mẫu của tôi',rows.slice(baseTemplates.length))+group('Mẫu có sẵn',rows.slice(0,baseTemplates.length))+mailNotice,
  btn('composeMail',icon('mail')+'Soạn thư mới')+btn('editTemplate',icon('plus')+'Thêm mẫu','primary'),'templates')
}
let editingTemplate=null;
function templateLayer(item,compose){
 editingTemplate=compose?null:item;
 const copy=item&&!item.id;
 const title=compose?(item?'Gửi email từ mẫu':'Soạn thư mới'):item?'Chỉnh sửa mẫu':'Thêm mẫu email';
 const text=compose?'Kiểm tra thư và nhấn Gửi trong Outlook. Thao tác này không tạo Ticket hay thay đổi mẫu.':
   copy?'Lưu thành mẫu riêng của bạn. Mẫu gốc vẫn được giữ lại.':'Mẫu chỉ lưu tên, tiêu đề và nội dung thư.';
 const controls=compose?
  recipientField('Email người nhận *','to','')+recipientField('CC','cc','')+recipientField('BCC','bcc','')+
  '<div id="dupAlert" class="recipWarning wide" role="status" hidden></div>':
  field('Tên mẫu *',input('title',item?.title,'text','required maxlength="70" placeholder="Nhập tên mẫu"'),true);
 layer(icon('mail')+title,
  '<div class="templateBar"><span class="note">'+esc(compose&&item?item.title+' · '+text:text)+'</span>'+fieldManagerButton()+'</div>'+
  '<div class="fields">'+controls+
  field('Tiêu đề *',input('subject',item?.subject,'text','required maxlength="150" placeholder="Nhập tiêu đề email"'),true)+
  field('Nội dung *','<textarea name="body" rows="8" required maxlength="5000" placeholder="Nhập nội dung email">'+esc(item?.body)+'</textarea>',true)+
  '<div class="wide" id="mailInsert"></div></div>'+mailNotice,
  btn('templates','Hủy')+(compose?submit('Gửi qua Outlook','send'):submit(copy?'Lưu bản riêng':'Lưu')),
  compose?'composeMail':'editTemplate');
 const f=dlg.querySelector('form').elements;
 if(compose){
  f.to.required=true;
  bindRecipients(f,()=>{
   const warning=duplicateNote({to:f.to.value,cc:f.cc.value,bcc:f.bcc.value});
   $('#dupAlert').textContent=warning;$('#dupAlert').hidden=!warning
  })
 }
 mailInsertControls();
 (compose?f.to:f.title).focus({preventScroll:true})
}
// Only text explicitly inserted by the author becomes part of an email.
function mailInsertControls(){
 const target=$('#mailInsert'),defs=settings.customFields||[];
 if(!defs.length){target.innerHTML='';return}
 target.innerHTML='<details class="recipients"><summary>Chèn thông tin từ trường Ticket</summary><div class="fields">'+
  field('Chọn trường','<select id="insertKey">'+defs.map((def,i)=>'<option value="'+i+'">'+esc(def.label)+'</option>').join('')+'</select>')+
  '<div id="insertValue"></div>'+btn('insertField',icon('plus')+'Chèn vào nội dung')+'</div></details>';
 const pick=$('#insertKey');
 (pick.onchange=()=>{
  const def=defs[+pick.value];
  const value=def.type==='dropdown'?'<select id="fieldValue">'+def.options.map(o=>'<option>'+esc(o)+'</option>').join('')+'</select>':
   def.type==='short'?'<input id="fieldValue" maxlength="255">':
   '<textarea id="fieldValue" rows="2" maxlength="2000" '+(def.type==='fixed'?'readonly':'')+'>'+esc(def.value)+'</textarea>';
  $('#insertValue').innerHTML=field(esc(def.label),value)
 })();
 target.querySelector('button').onclick=()=>{
  const value=$('#fieldValue').value.trim(),body=dlg.querySelector('form').elements.body;
  if(!value){$('#fieldValue').focus();return}
  if(body.value.length+value.length-(body.selectionEnd-body.selectionStart)>5000)return errorMsg('Nội dung vượt quá 5.000 ký tự.');
  body.setRangeText(value,body.selectionStart,body.selectionEnd,'end');body.focus()
 }
}
function sendTemplate(form){
 const draft=Object.fromEntries(new FormData(form));
 for(const key of recipientKeys){
  const list=mailTools.addresses(draft[key]);
  if((key==='to'&&!list.length)||list.some(addr=>addr.length>254||!/^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(addr)))
   return errorMsg('Kiểm tra email người nhận, CC và BCC.');
  draft[key]=list.join('; ')
 }
 if(!draft.subject.trim()||!draft.body.trim())return errorMsg('Nhập tiêu đề và nội dung email.');
 transfer(true,draft)
}
async function saveTemplate(form){
 if(working)return;
 const data=new FormData(form),item=editingTemplate;
 data.set('kind','template');
 if(item?.id)data.set('version',item.version);
 working=true;dlg.inert=true;
 try{
  const result=await records(item?.id,data);
  templates=templates.filter(t=>t.id!==result.id);
  templates.splice(baseTemplates.length,0,result);
  mutation++;channel?.postMessage('refresh');
  showTemplates(item?.id?'Đã cập nhật mẫu email.':'Đã thêm mẫu email.')
 }catch(err){errorMsg(err.message)}
 finally{working=false;dlg.inert=false}
}
async function removeTemplate(i){
 const item=templates[i];if(!item?.id||!confirm('Xóa mẫu “'+item.title+'”? Các Ticket đã lưu vẫn được giữ nguyên.'))return;
 const data=new FormData();data.set('remove','1');data.set('version',item.version);
 if(working)return;
 working=true;dlg.inert=true;
 try{
  await records(item.id,data);templates=templates.filter(x=>x!==item);
  mutation++;channel?.postMessage('refresh');showTemplates('Đã xóa mẫu email.')
 }catch(e){errorMsg(e.message)}
 finally{working=false;dlg.inert=false}
}
const quickTemplates=()=>'<div class="quick">'+baseTemplates.map((t,i)=>btn('pick',icon('mail')+'<span>'+esc(t.title)+'</span>'+icon('next'),'quickItem','data-index="'+i+'"')).join('')+'</div>';


loadRecords().then(()=>{
 const deepId=new URL(location.href).searchParams.get('ticket');
 const item=tickets.find(x=>String(x.id)===deepId);
 if(item)showTicket(item)
});
}
