const manager=$('#fieldManager');
const suggestions=values=>values.map(v=>'<option value="'+esc(v)+'"></option>').join('');
function agentControl(value){
 if(!settings.strictAgent){
  const names=settings.agentListManaged||settings.agents.length?settings.agents:agents;
  return input('name',value,'text','required maxlength="80" list="names" placeholder="Nhập hoặc chọn tên Agent"')+
    '<datalist id="names">'+suggestions(names)+'</datalist>'
 }
 const choices=new Set(settings.agents);
 if(value)choices.add(value);
 return '<select name="name" required><option value="">Chọn Agent</option>'+Array.from(choices,v=>
  '<option value="'+esc(v)+'"'+(value===v?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select>'
}
function creatorControl(value){
 const choices=[...new Set([accountEmail,...settings.emails,editing?.creatorEmail].filter(Boolean))];
 const manual=!accountEmail&&(!choices.length||Boolean(value&&!choices.includes(value)));
 const selected=choices.includes(value)?value:accountEmail;
 const options=choices.map(email=>'<option value="'+esc(email)+'"'+(email===selected?' selected':'')+'>'+esc(email)+'</option>').join('');
 const select=choices.length?'<select id="creatorList" aria-label="Email người tạo"'+(manual?'':' name="creatorEmail"')+' required>'+
  (accountEmail?'':'<option value="">Chọn email người tạo</option>')+options+
  (accountEmail?'':'<option value="manual"'+(manual?' selected':'')+'>Nhập email khác…</option>')+'</select>':'';
 return select+(accountEmail?'':'<input id="creatorManual" type="email" required aria-label="Nhập email người tạo" maxlength="254" placeholder="Nhận thông báo khi xử lý xong" '+
  (manual?'name="creatorEmail" value="'+esc(value)+'"':'hidden disabled')+'>')
}
function bindCreatorControl(){
 const list=$('#creatorList'),manual=$('#creatorManual');
 if(!list||!manual)return;
 list.onchange=()=>{
  const typing=list.value==='manual';
  manual.hidden=manual.disabled=!typing;
  if(typing){
   list.removeAttribute('name');manual.name='creatorEmail';manual.focus()
  }else{
   manual.removeAttribute('name');list.name='creatorEmail'
  }
 }
}
function fileLimits(){return 'Tối đa '+settings.fileCount+' tệp, tổng dung lượng '+settings.fileMB+' MB.'}
function applySettings(config){
 if(!config||config.revision<=settings.revision)return false;
 states.splice(0,states.length,...config.states);
 priorities.splice(0,priorities.length,...config.priorities);
 teams.splice(0,teams.length,...config.teams);
 ticketDepartments.splice(0,ticketDepartments.length,...config.departments);
 departments.splice(0,departments.length,...ticketDepartments.map(d=>d[1]));
 settings=config;
 drawDepartments();
 // Update the controls in place so the message, recipients and file input survive.
 if(dlg.open&&view==='draftTicket'){
  const f=dlg.querySelector('form').elements;
  for(const key of ['team','dep','priority','status']){
   if(f[key].tagName==='SELECT')f[key].innerHTML=optionList(key,f[key].value===''?null:+f[key].value)
  }
  $('#agentInput').innerHTML=agentControl(f.namedItem('name').value);
  const prior=f.namedItem('creatorEmail').value;
  $('#creatorControl').innerHTML=creatorControl(prior);
  bindCreatorControl();
  if(prior&&prior!==f.namedItem('creatorEmail').value)errorMsg('Danh sách email vừa thay đổi. Hãy kiểm tra lại Email người tạo.');
  $('#fileLimits').textContent=fileLimits();
  f.priority.onchange();
  if(!isLeader){
   if(!editing)f.status.value=settings.removed.states.includes(0)?'':'0';
   $('#agentStatus').innerHTML=state(+f.status.value)
  }
 }
 return true
}
function openTicketSettings(){
 if(!isLeader||working||loadFailed||manager.open)return;
 const initial=settings,draft=structuredClone(initial);
 // Plain suggestions have no IDs. Offer undo until save without keeping deleted contact data.
 const discarded={agents:[],emails:[]};
 const groups={
  agents:['Agent','Thêm tên Agent dùng chung. Nếu cho nhập tự do, Agent cũng có thể gõ tên mới.'],
  teams:['Team','Đổi tên sẽ cập nhật cả Ticket cũ. Ẩn để ngừng sử dụng trong đơn mới.'],
  departments:['Bộ phận tiếp nhận','Mã gồm 2–6 chữ hoặc số. Sau khi lưu, mã cố định để giữ số thứ tự riêng của bộ phận.'],
  priorities:['Mức độ ưu tiên và hạn phản hồi','Nhập số giờ cho từng mức. Ticket cũ giữ hạn đã cấp nếu không đổi mức ưu tiên.'],
  states:['Trạng thái','Xóa sẽ gỡ lựa chọn khỏi biểu mẫu. Tạo, tiếp nhận và đóng Ticket vẫn tự cập nhật trạng thái.'],
  emails:['Email người tạo','Chỉ thêm địa chỉ được phép chia sẻ với mọi người dùng Ticket. Người tạo có thể chọn email đăng nhập hoặc địa chỉ trong danh sách này.'],
  files:['Đính kèm','Đặt giới hạn cho tệp mới. Tối đa 5 tệp với tổng dung lượng 10 MB.']
 };
 manager.innerHTML='<header class="cap"><h2 id="managerTitle">'+icon('edit')+'Quản lý trường Ticket</h2>'+
 '<button type="button" class="close" aria-label="Đóng">'+icon('x')+'</button></header>'+
 '<form><div class="inside"><div class="fields">'+field('Chọn trường','<select id="groupKey">'+
 Object.entries(groups).map(([key,[name]])=>'<option value="'+key+'">'+name+'</option>').join('')+
 '</select>',true)+'</div><section id="choices"></section></div>'+
 '<div class="notice" role="alert" hidden></div><footer class="foot"><button type="button" class="btn">Hủy</button>'+
 submit('Lưu thay đổi')+'</footer></form>';
 const group=$('#groupKey'),choices=$('#choices'),notice=manager.querySelector('.notice');
 const dismiss=()=>manager.close();
 manager.querySelector('.close').onclick=manager.querySelector('footer .btn').onclick=dismiss;
 manager.oncancel=e=>{if(working)e.preventDefault()};
 function draw(){
  const key=group.value,list=draft[key],indexed=key in draft.hidden;
  const numeric=(value,k,max,label)=>'<input type="number" min="1" max="'+max+'" required aria-label="'+label+'" data-prop="'+k+'" value="'+value+'">';
  const hint='<p class="note">'+groups[key][1]+'</p>';
  if(key==='files'){
   choices.innerHTML=hint+'<div class="fields">'+field('Số tệp tối đa',numeric(draft.fileCount,'fileCount',5,'Số tệp tối đa'))+
    field('Tổng dung lượng (MB)',numeric(draft.fileMB,'fileMB',10,'Tổng dung lượng'))+'</div>';
   return
  }
  const dep=key==='departments',sla=key==='priorities';
  const strict=key==='agents'?'<label class="strict"><input type="checkbox" data-prop="strictAgent" '+(draft.strictAgent?'checked':'')+'> Chỉ chọn Agent trong danh sách</label>':'';
  const title=item=>dep?item[1]:item;
  const removed=indexed?draft.removed[key]:[];
  const trash=indexed?removed.map(i=>[i,title(list[i])]):discarded[key].map((v,i)=>[i,v]);
  const tools=(i,hidden,fixed)=>{
   const name=title(list[i])||'lựa chọn '+(i+1);
   const tool=(action,label,content)=>'<button type="button" class="'+(action==='toggle'?'btn':'icon-tool '+action)+'" data-change="'+action+'" title="'+esc(label+' '+name)+'" aria-label="'+esc(label+' '+name)+'">'+content+'</button>';
   const toggle=fixed&&!(key==='states'&&i<3)?tool('toggle',hidden?'Hiện':'Ẩn',hidden?'Hiện':'Ẩn'):'';
   return '<div class="optionTools">'+toggle+tool('edit','Chỉnh sửa',icon('edit'))+tool('remove','Xóa',icon('trash'))+'</div>'
  };
  const rows=list.map((item,i)=>{
   if(removed.includes(i))return '';
   const fixed=indexed&&i<initial[key].length,hidden=indexed&&draft.hidden[key].includes(i);
   return '<div class="optionRow'+(dep||sla?'':' simple')+(hidden?' inactive':'')+'" data-i="'+i+'">'+
     '<input data-prop="label" type="'+(key==='emails'?'email':'text')+'" maxlength="'+(key==='emails'?254:80)+'" required aria-label="'+groups[key][0]+' '+(i+1)+'" placeholder="Nhập lựa chọn" value="'+esc(title(item))+'">'+
     (dep?'<input data-prop="code" required aria-label="Mã bộ phận '+(i+1)+'" placeholder="Mã" maxlength="6" value="'+esc(item[3])+'" '+(fixed?'readonly':'')+'>':
     sla?numeric(draft.hours[i],'hours',8760,'Hạn phản hồi '+(i+1)):'')+tools(i,hidden,fixed)+'</div>'
  }).join('');
  choices.innerHTML=hint+strict+
   (rows&&(dep||sla)?'<div class="optionRow note"><span>Tên lựa chọn</span><span>'+(dep?'Mã':'Số giờ')+'</span><span></span></div>':'')+
   rows+'<button type="button" class="btn" data-change="add">'+icon('plus')+'Thêm lựa chọn</button>'+
   (trash.length?'<details class="optionTrash"><summary>Đã xóa ('+trash.length+')</summary>'+
    (indexed?'':'<small class="note">Có thể khôi phục trước khi lưu.</small>')+
    trash.map(([i,name])=>'<div data-i="'+i+'"><span>'+esc(name)+'</span><button type="button" class="btn" data-change="restore" aria-label="Khôi phục '+esc(name)+'">Khôi phục</button></div>').join('')+
    '</details>':'')
 }
 group.onchange=()=>{notice.hidden=true;draw()};
 choices.oninput=e=>{
  const el=e.target,key=group.value,i=Number(el.closest('[data-i]')?.dataset.i),prop=el.dataset.prop;
  if(prop==='label'){
   if(key==='departments')draft[key][i][1]=el.value;
   else draft[key][i]=el.value
  }else if(prop==='code')draft[key][i][3]=el.value.toUpperCase();
  else if(prop==='hours')draft.hours[i]=Number(el.value);
  else if(prop==='strictAgent')draft.strictAgent=el.checked;
  else if(prop==='fileCount'||prop==='fileMB')draft[prop]=Number(el.value)
 };
 choices.onclick=e=>{
  const button=e.target.closest('[data-change]');if(!button)return;
  const key=group.value,action=button.dataset.change,row=button.closest('[data-i]'),i=Number(row?.dataset.i);
  const list=draft[key],indexed=key in draft.removed;
  notice.hidden=true;
  if(action==='edit'){
   const control=row.querySelector('[data-prop="label"]');
   control.focus();control.select();return
  }
  if(action==='add'){
   list.push(key==='departments'?['','','','']:'');
   if(key==='priorities')draft.hours.push(8)
  }else if(action==='remove'){
   if(indexed&&i<initial[key].length){
    // Never shift persisted option IDs, even after clearing a label before deletion.
    list[i]=structuredClone(initial[key][i]);
    if(key==='priorities')draft.hours[i]=initial.hours[i];
    draft.removed[key].push(i);
    draft.hidden[key]=draft.hidden[key].filter(id=>id!==i)
   }else{
    const [item]=list.splice(i,1);
    if(!indexed&&item.trim())discarded[key].push(item);
    if(key==='priorities')draft.hours.splice(i,1)
   }
   notice.textContent='Đã gỡ lựa chọn. Nhấn Lưu thay đổi để áp dụng hoặc Hủy để bỏ các chỉnh sửa.';
   notice.hidden=false
  }else if(action==='restore'){
   if(indexed)draft.removed[key]=draft.removed[key].filter(id=>id!==i);
   else list.push(...discarded[key].splice(i,1))
  }else if(action==='toggle'){
   const ids=new Set(draft.hidden[key]);
   if(ids.has(i))ids.delete(i);else ids.add(i);
   draft.hidden[key]=[...ids]
  }
  draw();
  if(action==='add')choices.querySelector('[data-i="'+(list.length-1)+'"] input').focus()
 };
 manager.onsubmit=async e=>{
  e.preventDefault();if(working)return;
  working=true;manager.inert=true;
  try{
   const data=new FormData();data.set('settings',JSON.stringify(draft));
   const result=await records('settings',data);
   mutation++;applySettings(result);render();manager.close();
   channel?.postMessage('refresh');notify('Đã lưu cấu hình trường Ticket.')
  }catch(err){notice.textContent=err.message;notice.hidden=false}
  finally{manager.inert=false;working=false}
 };
 draw();manager.showModal();group.focus()
}
