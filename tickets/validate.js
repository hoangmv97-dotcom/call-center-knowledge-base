function ticketChange(form,old,kind,settings=ticketDefaults()){
 const error=message=>{throw new Error(message)};
 const str=k=>String(form.get(k)??'').trim();
 const valid=(v,n)=>v&&v.length<=n&&!/[\r\n\x00]/.test(v);
 const address=v=>valid(v,254)&&/^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(v);
 const range=(v,n)=>Number.isInteger(v)&&v>=0&&v<n;
 const v={...old};
 let uploads=[];
 if(old.id&&kind==='ticket'&&str('action')){
   switch(str('action')){
    case 'flag':v.flag=!old.flag;break;
    case 'start':v.status=1;break;
    case 'finish':v.status=2;break;
    default:return error('Không rõ thao tác.')
   }
 }else{
  v.subject=str('subject');v.body=str('body').replaceAll('\r\n','\n');
  if((v.subject&&!valid(v.subject,150))||v.body.length>5000)return error('Vui lòng kiểm tra tiêu đề và nội dung.');
  if(kind==='template'){
   if(!v.subject||!v.body)return error('Cần tiêu đề và nội dung để lưu mẫu.');
   v.title=str('title');if(!valid(v.title,70))return error('Cần nhập tên mẫu.');
  }else{
   if(!v.subject||!v.body)return error('Vui lòng nhập tiêu đề và nội dung Ticket.');
   if(form.has('creatorEmail')){
    v.creatorEmail=str('creatorEmail');
    if(v.creatorEmail&&!address(v.creatorEmail))return error('Email người tạo không hợp lệ.');
   }
   v.to=str('to');v.cc=str('cc');v.bcc=str('bcc');v.name=str('name');
   if([v.to,v.cc,v.bcc].some(x=>x.length>1000||(x&&!x.split(/[,;]/).every(s=>address(s.trim())))))return error('Kiểm tra email người nhận, CC và BCC.');
   if(!v.creatorEmail)return error('Vui lòng chọn hoặc nhập email người tạo.');
   if(!v.name)return error('Vui lòng chọn hoặc nhập tên Agent.');
   if(!valid(v.name,80))return error('Tên Agent không hợp lệ.');
   if(settings.strictAgent&&v.name&&v.name!==old.name&&!settings.agents.includes(v.name))return error('Vui lòng chọn Agent trong danh sách.');
   for(const [k,key] of Object.entries({team:'teams',priority:'priorities',status:'states'})){
     const n=settings[key].length;
     // Manual options are separate from automatic intake, start and finish actions.
     if(k==='status'&&!old.id&&!str(k)&&settings.removed.states.includes(0)){v.status=0;continue}
     if(old[k]!==Number(str(k))&&inactiveOption(settings,key,Number(str(k))))return error('Lựa chọn không còn sử dụng. Vui lòng chọn lại.');
     v[k]=Number(str(k));if(!str(k)||!range(v[k],n))return error('Kiểm tra thông tin Ticket.');
   }
   v.department=str('department');
   v.responseHours=responseHours(settings,old,v.priority);
   const dep=settings.departments.findIndex(([id])=>id===v.department);
   if(dep<0||(old.department!==v.department&&inactiveOption(settings,'departments',dep)))return error('Chọn bộ phận tiếp nhận.');
   const locks=settings.fixedFields||{};
   for(const [key,prop] of [['agents','name'],['teams','team'],['departments','department'],['priorities','priority']]){
    if(locks[key]==null)continue;
    const fixed=key==='departments'?settings.departments[locks[key]][0]:locks[key];
    if(v[prop]!==fixed&&(!old.id||v[prop]!==old[prop]))return error('Trường cố định đã thay đổi. Vui lòng kiểm tra lại Ticket.')
   }
   const schema=settings.customFields||[],previous=new Map((old.answers||[]).map(a=>[a.id,a]));
   if(form.has('fieldRevision')&&str('fieldRevision')!==String(settings.revision))
    return error('Cấu hình trường đã thay đổi. Làm mới danh sách và kiểm tra biểu mẫu trước khi lưu.');
   if(schema.length||previous.size){
    const answers=[];
    for(const field of schema){
     const before=previous.get(field.id);
     previous.delete(field.id);
     const value=field.type==='fixed'?(old.id&&before?.type==='fixed'?before.value:field.value):
       form.has(field.id)?str(field.id).replaceAll('\r\n','\n'):before?.value||'';
     if(field.required&&!value)return error('Vui lòng nhập '+field.label+'.');
     if(value&&value!==before?.value){
      if(field.type==='dropdown'&&!field.options.includes(value))return error('Chọn lại '+field.label+' trong danh sách.');
      if(field.type==='short'&&!valid(value,255))return error(field.label+': nhập tối đa 255 ký tự trên một dòng.');
      if(value.length>2000||value.includes('\0'))return error(field.label+': nhập tối đa 2.000 ký tự.')
     }
     if(value)answers.push({id:field.id,label:field.label,type:field.type,value})
    }
    // Retired fields remain readable on historical tickets.
    v.answers=[...answers,...previous.values()]
   }
   v.files=str('clearFiles')==='1'?[]:[...(old.files||[])];
   uploads=form.getAll('attachment').filter(f=>typeof f!=='string'&&f.name);
   const {fileCount,fileMB}=settings;
   if(uploads.length&&(v.files.length+uploads.length>fileCount||uploads.some(f=>!valid(f.name,180)||f.size===0)||
     [...v.files,...uploads].reduce((s,f)=>s+f.size,0)>fileMB*1048576))
    return error('Chọn tối đa '+fileCount+' tệp có nội dung, tổng không quá '+fileMB+' MB.');
  }
 }
 return {v,uploads}
}

// List indices and department identifiers remain stable for existing tickets.
function validateTicketSettings(input,old){
 const next=ticketDefaults();
 function check(ok,message='Kiểm tra lại cấu hình trường Ticket.'){if(!ok)throw Error(message)}
 const integer=(x,max)=>Number.isInteger(x)&&x>0&&x<=max;
 function label(s,max=80){
  check(typeof s==='string'&&s.trim()&&s.length<=max&&!/[\x00-\x1f<>]/.test(s),'Nhập tên hợp lệ cho từng lựa chọn.');
  return s.trim().normalize('NFC')
 }
 const codes=new Set(['NA']);
 for(const [key,limit] of Object.entries({teams:100,departments:100,priorities:30,states:20,agents:500,emails:500})){
  const rows=input[key],indexed=key in next.hidden;
  check(Array.isArray(rows)&&rows.length<=limit&&(!indexed||rows.length>=old[key].length),'Kiểm tra số lượng lựa chọn hoặc khôi phục mục đã xóa.');
  const seen=new Set();
  next[key]=rows.map((entry,i)=>{
   const text=label(key==='departments'?entry?.[1]:entry,key==='emails'?254:80);
   const name=text.toLowerCase();
   check(!seen.has(name),'Lựa chọn bị trùng. Kiểm tra cả mục đã xóa để khôi phục.');
   seen.add(name);
   if(key==='emails')check(/^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(text),'Email gợi ý không hợp lệ.');
   if(key!=='departments')return text;
   const prev=old.departments[i],code=label(entry[3],6).toUpperCase();
   check(/^[A-Z0-9]{2,6}$/.test(code)&&!codes.has(code),'Mã bộ phận cần 2–6 chữ hoặc số, không trùng và khác NA.');
   codes.add(code);
   check(!prev||(code===prev[3]&&entry[0]===prev[0]),'Không thể thay mã bộ phận đã lưu.');
   return [prev?.[0]||'custom-'+code.toLowerCase(),text,prev?.[2]||ticketDepartments[i%ticketDepartments.length][2],code]
  });
  if(indexed){
   const hidden=input.hidden?.[key],removed=input.removed?.[key]??old.removed[key];
   check(Array.isArray(removed)&&removed.every(i=>Number.isInteger(i)&&i>=0&&i<old[key].length));
   next.removed[key]=[...new Set(removed)];
   for(const id of next.removed[key]){
    check(JSON.stringify(next[key][id])===JSON.stringify(old[key][id]),'Không thể đổi tên lựa chọn trong thùng rác.');
    if(key==='priorities')check(input.hours?.[id]===old.hours[id])
   }
   check(Array.isArray(hidden)&&hidden.every(i=>Number.isInteger(i)&&i>=(key==='states'?3:0)&&i<rows.length));
   next.hidden[key]=[...new Set(hidden)];
   if(key!=='states')check(rows.some((_,i)=>!inactiveOption(next,key,i)),
    'Cần ít nhất một lựa chọn cho '+({teams:'Team',priorities:'Mức độ ưu tiên',departments:'Bộ phận tiếp nhận'}[key])+'. Thêm hoặc khôi phục một lựa chọn trước khi lưu.')
  }
 }
 check(Array.isArray(input.hours)&&input.hours.length===next.priorities.length&&input.hours.every(x=>integer(x,8760)),'Hạn phản hồi phải từ 1 đến 8.760 giờ.');
 next.hours=input.hours;
 check(integer(input.fileCount,5)&&integer(input.fileMB,10),'Tối đa 5 tệp và tổng dung lượng 10 MB.');
 next.fileCount=input.fileCount;next.fileMB=input.fileMB;
 next.agentListManaged=Boolean(old.agentListManaged||old.agents.length||next.agents.length);
 next.strictAgent=input.strictAgent===true;
 check(!next.strictAgent||next.agents.length,'Thêm Agent trước khi bật chế độ chỉ chọn từ danh sách.');
 // Keep a separate identity for each field so renaming it never reassigns old answers.
 const custom=input.customFields??old.customFields??[];
 check(Array.isArray(custom)&&custom.length<=30,'Mỗi biểu mẫu có tối đa 30 trường bổ sung.');
 const ids=new Set(),names=new Set(['agent','team','email người tạo','bộ phận tiếp nhận','mức độ ưu tiên','trạng thái','hạn phản hồi','tiêu đề ticket','nội dung','đính kèm']);
 next.customFields=custom.map(f=>{
  check(typeof f?.id==='string'&&/^cf_[a-z0-9-]{8,48}$/.test(f.id)&&!ids.has(f.id));
  ids.add(f.id);
  const name=label(f.label);
  check(!names.has(name.toLowerCase()),'Tên trường đã có trong biểu mẫu. Vui lòng chọn tên khác.');
  names.add(name.toLowerCase());
  check(['short','long','dropdown','fixed'].includes(f.type));
  const item={id:f.id,label:name,type:f.type,required:f.type!=='fixed'&&f.required===true};
  if(f.type==='dropdown'){
   check(Array.isArray(f.options)&&f.options.length&&f.options.length<=100,name+': nhập từ 1 đến 100 lựa chọn.');
   item.options=f.options.map(v=>label(v,150));
   check(new Set(item.options.map(v=>v.toLowerCase())).size===item.options.length,name+': có lựa chọn trùng nhau.')
  }
  if(f.type==='fixed'){
   check(typeof f.value==='string'&&f.value.trim()&&f.value.length<=2000&&!f.value.includes('\0'),name+': nhập nội dung cố định.');
   item.value=f.value.trim()
  }
  return item
 });
 const locks=input.fixedFields??old.fixedFields??{};
 next.fixedFields={};
 for(const key of ['teams','departments','priorities']){
  const i=locks[key];
  if(i==null)continue;
  check(Number.isInteger(i)&&i>=0&&i<next[key].length&&!inactiveOption(next,key,i),'Chọn giá trị cố định còn sử dụng.');
  next.fixedFields[key]=i
 }
 if(locks.agents!=null){
  next.fixedFields.agents=label(locks.agents);
  next.strictAgent=false
 }
 next.revision=old.revision+1;
 return next
}
