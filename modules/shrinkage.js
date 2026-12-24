function matchesLeaveDates(entry,from,to){
  return (!from||entry.end.slice(0,10)>=from)&&(!to||entry.start.slice(0,10)<=to);
}
function leaveApprovalDraft(entry,types,details){
  const field=details.find(([label,value])=>/^(?:e-?mail(?: (?:của )?(?:agent|người tạo|nhân viên))?|địa chỉ e-?mail)$/iu.test(label.trim())&&
    typeof value==='string'&&/^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/.test(value.trim()));
  return {to:field?.[1].trim()||'',subject:'Thông báo duyệt đơn nghỉ',
    body:'Dear '+entry.agent+',\n\nĐơn '+types.join(' và ')+' của bạn đã được duyệt.'};
}
function shouldNotifyLeave(admin,previous,saved){
  return Boolean(admin&&previous&&previous.status!=='approved'&&saved?.status==='approved');
}
function renderShrinkage(getConfig=()=>null){
  const fieldName=key=>formFieldLabel('shrinkage',getConfig(),key);
  const endpoint='/api/shrinkage';
  const teamOptions=()=>getConfig()?.leaveTeams??defaultLeaveTeams;
  const teamName=entry=>teamOptions().find(team=>team.id===entry.teamId)?.name||entry.team;
  const typeOptions=()=>getConfig()?.leaveTypes??defaultLeaveTypes;
  const idsFor=entry=>entry?.types??(entry?.type?[entry.type]:[]);
  const typeName=(id,entry)=>typeOptions().find(type=>type.id===id)?.name||
    (entry?.typeLabels?.[idsFor(entry).indexOf(id)]||defaultLeaveTypes.find(type=>type.id===id)?.name||id);
  const dateFormat=new Intl.DateTimeFormat(currentPrefs.language==='en'?'en-GB':'vi-VN',{dateStyle:'short',timeZone:'UTC'});
  const readableDate=value=>dateFormat.format(new Date(value.slice(0,10)+'T00:00:00Z'));
  const dayText=value=>new Intl.NumberFormat(currentPrefs.language==='en'?'en-GB':'vi-VN').format(value)+' '+ui('ngày');
  const draftKey=mayManage?'hotline-leave-draft-admin':'hotline-leave-draft-agent';
  const statuses=[['pending','Chờ duyệt'],['approved','Đã duyệt'],['rejected','Từ chối']];
  const label=(options,value)=>ui(options.find(([key])=>key===value)?.[1]||value);
  const format=new Intl.DateTimeFormat(currentPrefs.language==='en'?'en-GB':'vi-VN',{dateStyle:'short',timeStyle:'short',timeZone:'UTC'});
  const status=h('p',{class:'mut shrinkage-status',role:'status',text:ui('Đang tải danh sách đăng ký…')});
  const body=h('tbody'),columns=h('tr');
  let registrations=[],tag='',pendingRead=false,saveCount=0,editor=null,feedbackTimer;
  const search=workspaceSearch('Tìm theo Agent, Team hoặc lý do…',draw);
  const statusFilter=h('select',{'aria-label':ui('Lọc trạng thái'),onchange:draw},[
    h('option',{value:'',text:ui('Tất cả trạng thái')}),
    ...statuses.map(([value,name])=>h('option',{value,text:ui(name)}))
  ]);
  const teamFilter=h('select',{'aria-label':ui('Lọc theo đội'),onchange:draw});
  const fromDate=h('input',{type:'date',oninput:draw});
  const toDate=h('input',{type:'date',oninput:draw});
  const rangeError=h('p',{class:'shrinkage-error',role:'alert'});
  const clear=h('button',{type:'button',text:ui('Xóa bộ lọc'),onclick:()=>{resetFilters();draw();}});
  const filters=h('div',{class:'leave-filters'},[
    labeled('Team',teamFilter),labeled(ui('Từ ngày'),fromDate),labeled(ui('Đến ngày'),toDate),clear
  ]);
  function resetFilters(){
    for(const control of [search.input,statusFilter,teamFilter,fromDate,toDate])control.value='';
  }
  const teamKey=entry=>entry.teamId||teamOptions().find(t=>t.name===entry.team)?.id||
    defaultLeaveTeams.find(t=>t.name===entry.team)?.id||'legacy:'+entry.team;
  function refresh(){
    const teams=new Map(teamOptions().map(t=>[t.id,t.name]));
    for(const entry of registrations){
      const key=teamKey(entry);
      if(!teams.has(key))teams.set(key,entry.team);
    }
    const selected=teamFilter.value;
    teamFilter.replaceChildren(h('option',{value:'',text:ui('Tất cả Team')}),
      ...Array.from(teams,([value,text])=>h('option',{value,text})));
    teamFilter.value=teams.has(selected)?selected:'';
    draw();
  }
  const add=actionButton('Tạo đơn nghỉ','add',()=>openRegistration(),'p');
  const table=h('table',{'aria-label':ui('Danh sách đăng ký')},[
    h('thead',{},[columns]),body
  ]);
  const list=h('div',{class:'shrinkage-list',tabindex:'0',role:'region','aria-label':ui('Danh sách đăng ký')},[table]);
  function draw(){
    const config=getConfig();
    const titles=[fieldName('agent'),fieldName('team'),ui('Ngày'),fieldName('type'),fieldName('note'),fieldName('replacement'),
      ...(config?.formFields||[]).map(field=>field.name),fieldName('status')];
    columns.replaceChildren(...titles.map(text=>h('th',{scope:'col',text})));
    body.replaceChildren();
    const query=norm(search.input.value.trim());
    const from=fromDate.value,to=toDate.value,team=teamFilter.value;
    const invalid=Boolean(from&&to&&from>to);
    rangeError.textContent=invalid?ui('Đến ngày không thể trước Từ ngày.'):'';
    toDate.setAttribute('aria-invalid',String(invalid));
    list.hidden=invalid;
    if(invalid)return;
    const matches=registrations.filter(entry=>(!statusFilter.value||entry.status===statusFilter.value)&&
      (!team||teamKey(entry)===team)&&matchesLeaveDates(entry,from,to)&&
      norm([entry.agent,teamName(entry),entry.note,...idsFor(entry).map(id=>typeName(id,entry))].join(' ')).includes(query));
    if(!matches.length)body.append(h('tr',{},[h('td',{colspan:titles.length,class:'mut',
      text:ui(registrations.length?'Không tìm thấy đăng ký phù hợp.':'Chưa có đăng ký nào.')})]));
    for(const entry of matches){
      body.append(h('tr',{},[
        h('td',{text:entry.agent}),h('td',{text:teamName(entry)}),
        entry.dateOnly?h('td',{},[h('span',{text:readableDate(entry.start)+' – '+readableDate(entry.end)}),h('br'),
          h('small',{class:'mut',text:dayText(countLeaveDays(entry.start.slice(0,10),entry.end.slice(0,10)))})]):
          h('td',{},[h('time',{datetime:entry.start+'+07:00',text:format.format(new Date(entry.start+'Z'))}),h('br'),
          h('time',{datetime:entry.end+'+07:00',text:'– '+format.format(new Date(entry.end+'Z'))})]),
        h('td',{text:idsFor(entry).map(id=>typeName(id,entry)).join(' · ')}),h('td',{text:entry.note||'—'}),
        h('td',{text:entry.replacement||'—'}),
        ...formFieldDetails(config,entry).map(([label,value,type])=>h('td',{},[formFieldValue('shrinkage',label,value,type)])),
        h('td',{},[h('div',{class:'shrinkage-review-cell'},[
          h('span',{class:'shrinkage-badge',text:label(statuses,entry.status)}),
          !isLeader&&entry.status!=='pending'?null:adminActions([[isLeader?'Chỉnh sửa / Duyệt':'Chỉnh sửa','edit',()=>openRegistration(entry)],['Xóa','remove',()=>openRegistration(entry,true)]])
        ])])
      ]));
    }
    labelGridRows(columns,body);
  }
  async function read(){
    if(pendingRead||document.visibilityState==='hidden')return;
    const started=saveCount;
    pendingRead=true;
    try{
      const response=await appFetch(endpoint,{headers:tag?{'If-None-Match':tag}:{}});
      if(response.status===304)return;
      if(!response.ok)throw Error();
      const data=await response.json();
      if(started!==saveCount)return;
      registrations=data.registrations;tag=response.headers.get('ETag')||'';
      refresh();
      if(!feedbackTimer)status.textContent='';
    }catch{if(!tag)status.textContent=ui('Chưa tải được danh sách đăng ký.');}
    finally{pendingRead=false;}
  }
  function approvalMail(entry){
    /*MAIL_LINK*/
    const draft=leaveApprovalDraft(entry,idsFor(entry).map(id=>typeName(id,entry)),formFieldDetails(getConfig(),entry));
    const box=modal(ui('Thông báo duyệt đơn nghỉ'),'shrinkage-form leave-form');
    const to=h('input',{type:'email',required:'',maxlength:254,value:draft.to,placeholder:ui('Nhập email Agent')});
    const subject=h('input',{required:'',maxlength:150,value:draft.subject});
    const body=h('textarea',{required:'',rows:5,maxlength:5000});
    body.value=draft.body;
    const warning=h('p',{role:'alert',class:'shrinkage-error'});
    box.body.append(labeled(ui('Email người nhận'),to),labeled(ui('Tiêu đề'),subject),labeled(ui('Nội dung'),body),
      h('small',{class:'mut',text:ui('Đơn đã được duyệt. Kiểm tra người nhận và nhấn Gửi trong Outlook.')}),warning);
    function compose(web){
      for(const control of [to,subject,body]){
        if(!control.reportValidity())return;
        if(!control.value.trim()){control.focus();warning.textContent=ui('Nhập đầy đủ thông tin email.');return;}
      }
      const {url,long}=link({to:to.value.trim(),subject:subject.value.trim(),body:body.value.trim()},web);
      warning.textContent=long?ui('Kiểm tra phần cuối thư và sao chép nội dung nếu thiếu.'):'';
      if(web)window.open(url,'_blank','noopener,noreferrer');
      else window.location.href=url;
    }
    box.footer.append(h('button',{type:'button',text:ui('Đóng'),onclick:()=>box.node.close()}),
      actionButton('Gửi Outlook','mail',()=>compose(true)),
      h('button',{type:'button',class:'p',text:ui('Thông Báo'),onclick:()=>compose(false)}));
    to.focus();
  }
  function openRegistration(entry,removeNow=false){
    if(editor||(!mayManage&&entry)||(!isLeader&&(removeNow||entry&&entry.status!=='pending')))return;
    let draft={};
    if(!entry)try{draft=JSON.parse(sessionStorage.getItem(draftKey)||'{}')||{};}catch{}
    const initial=entry||draft;
    const box=modal(ui(!entry?'Đơn đăng ký':isLeader?'Chỉnh sửa / Duyệt':'Chỉnh sửa đơn nghỉ'),'shrinkage-form leave-form');
    editor=box.node;
    const id=entry?.id||crypto.randomUUID();
    const teams=[...teamOptions()];
    const initialTeam=(initial.teamId||teams.find(team=>team.name===initial.team)?.id||
      defaultLeaveTeams.find(team=>team.name===initial.team)?.id||(entry?.team?'legacy':''));
    if(entry?.team&&initialTeam&&!teams.some(team=>team.id===initialTeam))
      teams.push({id:initialTeam,name:entry.team,agents:[]});
    const currentTeam=()=>teams.find(item=>item.id===team.value);
    const team=h('select',{required:''},[h('option',{value:'',text:ui('Chọn Team')}),
      ...teams.map(item=>h('option',{value:item.id,text:item.name}))]);
    team.value=initialTeam;
    const agentField=h('div'),config=getConfig();
    let agent;
    function drawAgent(value=''){
      const roster=currentTeam()?.agents||[];
      const agentType=config?.formControls?.agent?.type;
      if(roster.length&&(!agentType||agentType==='select')){
        const choices=value&&!roster.includes(value)&&entry?.agent===value?[...roster,value]:roster;
        agent=h('select',{required:''},[h('option',{value:'',text:ui('Chọn Agent')}),
          ...choices.map(name=>h('option',{value:name,text:name}))]);
        agent.value=choices.includes(value)?value:'';
      }else agent=standardFormInput('shrinkage',agentType==='select'?null:config,'agent',value,120,true);
      agent.disabled=!currentTeam();
      agentField.replaceChildren(labeled(fieldName('agent'),agent));
    }
    team.addEventListener('change',()=>drawAgent());
    drawAgent(initial.agent||'');
    const start=h('input',{type:'date',required:'',value:(initial.start||'').slice(0,10)});
    const end=h('input',{type:'date',required:'',value:(initial.end||'').slice(0,10)});
    const available=typeOptions().map(type=>({...type}));
    for(const id of idsFor(entry))if(!available.some(type=>type.id===id))available.push({id,name:typeName(id,entry)});
    const selected=new Set(idsFor(initial).filter(id=>available.some(type=>type.id===id)));
    const selectionText=h('span');
    const typeLabelId='shrinkage-leave-type-label';
    const optionsId=typeLabelId+'-options';
    const choose=h('button',{type:'button',class:'leave-type-trigger','aria-expanded':'false',
      'aria-controls':optionsId,'aria-labelledby':typeLabelId+' '+typeLabelId+'-value',
      onclick:()=>toggleTypes(list.hidden)},[selectionText]);
    selectionText.id=typeLabelId+'-value';
    const choices=[];
    const list=h('div',{id:optionsId,class:'leave-choice-list',role:'group',hidden:'','aria-labelledby':typeLabelId},[
      h('p',{class:'mut',text:ui(available.length?'Chọn tối đa hai loại đơn.':'Chưa có loại đơn.')})
    ]);
    const typeField=h('div',{class:'leave-type-field'},[choose,list]);
    function toggleTypes(open){
      list.hidden=!open;
      choose.setAttribute('aria-expanded',String(open));
    }
    for(const {id,name} of available){
      const check=h('input',{type:'checkbox'});
      check.checked=selected.has(id);
      check.addEventListener('change',()=>{
        if(check.checked&&selected.size<2)selected.add(id);
        if(!check.checked)selected.delete(id);
        drawSelection();
      });
      choices.push([id,check]);
      list.append(labeled(name,check));
    }
    function drawSelection(){
      selectionText.textContent=selected.size?[...selected].map(id=>typeName(id,entry)).join(' · '):ui('Chọn loại đơn');
      for(const [id,check] of choices){
        check.checked=selected.has(id);
        check.disabled=selected.size>=2&&!check.checked;
      }
    }
    typeField.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||list.hidden)return;
      event.preventDefault();
      event.stopPropagation();
      toggleTypes(false);
      choose.focus();
    });
    box.node.addEventListener('focusin',event=>{
      if(!list.hidden&&event.target!==box.node&&!typeField.contains(event.target))toggleTypes(false);
    });
    box.node.addEventListener('pointerdown',event=>{
      if(!list.hidden&&!typeField.contains(event.target))toggleTypes(false);
    });
    drawSelection();
    const noteLimit=Math.max(500,entry?.note?.length||0);
    const note=standardFormInput('shrinkage',config,'note',initial.note,noteLimit,!entry,ui('Nhập lý do'));
    const noteCount=h('small',{class:'leave-reason-count',...(note.tagName==='SELECT'?{hidden:''}:{})});
    const updateNoteCount=()=>{noteCount.textContent=note.value.length+'/'+noteLimit;};
    note.addEventListener('input',updateNoteCount);updateNoteCount();
    const replacement=standardFormInput('shrinkage',config,'replacement',initial.replacement,120,false,ui('Nhập tên người thay thế'));
    const extras=formFieldInputs(config,entry,'shrinkage');
    const state=entry&&isLeader?h('select',{},statuses.map(([value,name])=>h('option',{value,text:ui(name)}))):null;
    if(state)state.value=entry.status;
    const error=h('p',{class:'shrinkage-error',role:'alert'});
    const count=h('output',{'aria-live':'polite'});
    const period=h('p',{class:'mut'});
    function updateDays(){
      const days=countLeaveDays(start.value,end.value);
      count.textContent=dayText(days);
      period.textContent=days?readableDate(start.value)+(start.value===end.value?'':' – '+readableDate(end.value)):ui('Chọn khoảng ngày nghỉ');
    }
    for(const field of [start,end])field.addEventListener('input',updateDays);
    updateDays();
    box.body.append(
      h('div',{class:'leave-person-grid'},[labeled(fieldName('team'),team),agentField]),
      h('section',{},[h('h3',{id:typeLabelId,text:fieldName('type')+' *'}),typeField]),
      h('section',{},[h('h3',{text:ui('Thời gian nghỉ')}),
        h('div',{class:'leave-date-grid'},[labeled(fieldName('start')+' *',start),labeled(fieldName('end')+' *',end)])]),
      h('details',{class:'leave-details',open:''},[h('summary',{text:ui('Chi tiết nghỉ')}),period]),
      h('div',{class:'leave-count'},[h('span',{text:ui('Số ngày nghỉ')}),count]),
      h('section',{},[labeled(fieldName('note')+' *',note),noteCount]),
      labeled(fieldName('replacement'),replacement),
      ...extras.map(({node})=>node));
    if(state)box.body.append(labeled(fieldName('status'),state));
    box.body.append(error);
    function draftValues(){
      const item=currentTeam();
      return {agent:agent.value,team:item?.name||'',teamId:item?.id==='legacy'?'':item?.id||'',
        types:[...selected],note:note.value,start:start.value,end:end.value,replacement:replacement.value};
    }
    let saving=false;
    const save=h('button',{type:'button',class:'p',text:ui(entry?'Lưu':'Gửi đơn'),onclick:async()=>{
      if(saving)return;
      if(![team,agent].every(field=>field.reportValidity()))return;
      if(!selected.size){error.textContent=ui('Chọn loại đơn');choose.focus();toggleTypes(true);return;}
      if(![start,end,note].every(field=>field.reportValidity()))return;
      if(!countLeaveDays(start.value,end.value)){error.textContent=ui('Đến ngày không thể trước Từ ngày.');return;}
      if(!entry&&!note.value.trim()){error.textContent=ui('Nhập lý do');note.focus();return;}
      saving=true;box.node.inert=true;error.textContent='';
      try{
        const preserveTime=entry&&!entry.dateOnly&&entry.start.slice(0,10)===start.value&&entry.end.slice(0,10)===end.value;
        const registration={id,...draftValues(),dateOnly:!preserveTime,
          start:preserveTime?entry.start:start.value+'T00:00',
          end:preserveTime?entry.end:end.value+'T23:59'};
        if(entry)Object.assign(registration,{status:state?.value??entry.status,version:entry.version??null});
        if(extras.length)registration.formValues=await collectFormFieldValues(extras);
        const response=await appFetch(endpoint,{method:entry?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(registration)});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||ui('Chưa lưu được thay đổi.'));
        saveCount++;tag='';
        registrations=registrations.some(row=>row.id===id)?
          registrations.map(row=>row.id===id?data.registration:row):[data.registration,...registrations];
        if(!entry)resetFilters();
        refresh();
        status.textContent=ui(!entry&&data.registration.status==='pending'?'Đã gửi đơn nghỉ. Chờ Owner duyệt.':'Đã lưu đăng ký.');
        clearTimeout(feedbackTimer);
        feedbackTimer=setTimeout(()=>{status.textContent='';feedbackTimer=null;},4500);
        if(!entry)try{sessionStorage.removeItem(draftKey);}catch{}
        box.node.close();
        if(shouldNotifyLeave(isLeader,entry,data.registration))approvalMail(data.registration);
      }catch(err){error.textContent=err.message;}
      finally{saving=false;box.node.inert=false;}
    }});
    if(entry&&isLeader)box.footer.append(h('button',{type:'button',text:ui('Xóa đăng ký'),onclick:remove}));
    if(entry)box.footer.append(
      h('button',{type:'button',text:ui('Hủy'),onclick:()=>box.node.close()}));
    else box.footer.append(h('button',{type:'button',text:ui('Lưu nháp'),onclick:()=>{
      try{
        sessionStorage.setItem(draftKey,JSON.stringify(draftValues()));
        status.textContent=ui('Đã lưu nháp trong tab này.');box.node.close();
      }catch{error.textContent=ui('Chưa lưu được thay đổi.');}
    }}));
    box.footer.append(save);
    async function remove(){
      if(saving)return;
      if(!confirm(ui('Xóa đăng ký này?'))){if(removeNow)box.node.close();return;}
      saving=true;box.node.inert=true;error.textContent='';
      try{
        const response=await appFetch(endpoint,{method:'DELETE',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id,version:entry.version??null})});
        if(!response.ok){
          const data=await response.json();
          throw Error(data.error||ui('Chưa lưu được thay đổi.'));
        }
        saveCount++;tag='';
        registrations=registrations.filter(row=>row.id!==id);
        refresh();status.textContent=ui('Đã xóa đăng ký.');box.node.close();
      }catch(err){error.textContent=err.message;}
      finally{saving=false;box.node.inert=false;}
    }

    box.node.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
    box.node.addEventListener('close',()=>{editor=null;add.focus();read();},{once:true});
    if(removeNow)remove();else team.focus();
  }
  refresh();read();
  document.addEventListener('visibilitychange',read);
  window.addEventListener('focus',read);
  setInterval(read,2000);
  return h('section',{onformconfig:refresh},[h('div',{class:'shrinkage-toolbar sbar workspace-tools'},
    [search.node,statusFilter,add,filters,rangeError]),status,list]);
}
