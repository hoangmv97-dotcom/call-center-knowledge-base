function renderSchedule(isProject=false,getConfig=()=>null){
  const moduleId=isProject?'project':'schedule';
  const fieldName=key=>formFieldLabel(moduleId,getConfig(),key);
  const endpoint=isProject?'/api/project-schedule':'/api/schedule';
  const copy=isProject?{
    entry:'Công việc',add:'Thêm công việc',edit:'Sửa công việc',remove:'Xóa công việc',
    empty:'Chưa có công việc trong ngày này.',confirm:'Xóa công việc này?'
  }:{
    entry:'Ca làm',add:'Thêm ca',edit:'Sửa ca',remove:'Xóa ca',
    empty:'Chưa có ca làm trong ngày này.',confirm:'Xóa ca làm này?'
  };

  const configuredTeams=()=>scheduleTeamsFor(isProject,getConfig()?.scheduleTeams);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const locale=currentPrefs.language==='en'?'en-GB':'vi-VN';
  const format=options=>new Intl.DateTimeFormat(locale,{...options,timeZone:'UTC'});
  const monthFormat=format({month:'long',year:'numeric'}),dateFormat=format({dateStyle:'full'});
  const weekdayFormat=format({weekday:'short'});
  const iso=date=>date.toISOString().slice(0,10);
  let selected=today;
  let month=new Date(today.slice(0,7)+'-01');
  let shifts=[],revision=null,loading=false,editor=null,selectedTeam=configuredTeams()[0]?.id||'';
  const grid=h('div',{class:isProject?'schedule-grid project-grid':'schedule-grid'}),agenda=h('section',{class:'schedule-agenda'});
  const teamPicker=h('div',{class:'schedule-teams',role:'group','aria-label':ui('Lịch theo đội')});
  const teamButtons=new Map();
  function visibleTeams(){
    const teams=new Map(configuredTeams().map(({id,name})=>[id,name]));
    for(const shift of shifts){
      // Retain archived CS rows in the full calendar on save without restoring the tab.
      if(isProject&&shift.team==='cs')continue;
      if(shift.team&&!teams.has(shift.team))teams.set(shift.team,shift.teamName||shift.team);
    }
    return [...teams];
  }
  function drawTeams(){
    const teams=visibleTeams();
    if(shifts.some(shift=>!shift.team))teams.push(['',ui('Chưa Phân Đội')]);
    if(!teams.some(([id])=>id===selectedTeam))selectedTeam=teams[0]?.[0]||'';
    if(teams.length!==teamButtons.size||teams.some(([id,name])=>teamButtons.get(id)?.textContent!==name)){
      teamButtons.clear();
      for(const [key,name] of teams)teamButtons.set(key,h('button',{type:'button',text:name,onclick:()=>{selectedTeam=key;draw();}}));
      teamPicker.replaceChildren(...teamButtons.values());
    }
    for(const [key,button] of teamButtons)button.setAttribute('aria-pressed',String(key===selectedTeam));
  }
  const monthTitle=h('strong',{'aria-live':'polite'}),status=h('p',{class:'schedule-status',role:'status',text:ui('Đang tải lịch…')});
  const datePicker=h('input',{type:'date',min:'0001-01-01',max:'9999-12-31','aria-label':ui('Đi đến ngày'),
    onchange:()=>{if(datePicker.value&&datePicker.validity.valid)selectDate(datePicker.value);}});
  const add=actionButton(copy.add,'add',()=>openShift(),'p');
  const changeMonth=delta=>selectDate(iso(new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+delta,1))));
  function selectDate(date){selected=date;month=new Date(date.slice(0,7)+'-01');draw();}
  const header=h('div',{class:'schedule-header sbar workspace-tools'},[
    h('div',{class:'schedule-month'},[
      recordAction(ui('Tháng trước'),'<path d="m15 6-6 6 6 6"/>',()=>changeMonth(-1)),monthTitle,
      recordAction(ui('Tháng sau'),'<path d="m9 6 6 6-6 6"/>',()=>changeMonth(1)),
      h('button',{type:'button',text:ui('Hôm nay'),onclick:()=>selectDate(today)}),datePicker
    ]),mayManage?add:null
  ]);
  function draw(){
    monthTitle.textContent=monthFormat.format(month);
    datePicker.value=selected;
    drawTeams();
    add.disabled=revision===null||!configuredTeams().some(team=>team.id===selectedTeam);
    const sorted=shifts.filter(shift=>(shift.team||'')===selectedTeam).sort((a,b)=>a.start.localeCompare(b.start));
    const byDay=new Map();
    for(const shift of sorted){
      if(!byDay.has(shift.date))byDay.set(shift.date,[]);
      byDay.get(shift.date).push(shift);
    }
    grid.replaceChildren();
    for(let i=0;i<7;i++)grid.append(h('span',{class:'schedule-weekday',text:weekdayFormat.format(Date.UTC(2024,0,i+1))}));
    for(let i=0;i<(month.getUTCDay()+6)%7;i++)grid.append(h('span',{'aria-hidden':'true'}));
    const year=month.getUTCFullYear(),index=month.getUTCMonth();
    const days=new Date(Date.UTC(year,index+1,0)).getUTCDate();
    for(let day=1;day<=days;day++){
      const date=new Date(Date.UTC(year,index,day)),key=iso(date),entries=byDay.get(key)||[],count=entries.length;
      const button=h('button',{class:'schedule-day',type:'button','data-date':key,'aria-pressed':String(key===selected),
        'aria-label':dateFormat.format(date)+(count?', '+count+' '+ui(copy.entry):''),onclick:()=>{
          selectDate(key);
          grid.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        }},[
          h('span',{text:day}),isProject?entries.slice(0,2).map(shift=>h('span',{class:'project-day-title','aria-hidden':'true',text:shift.title})):[],
          !isProject&&count?h('span',{class:'schedule-dot','aria-hidden':'true'}):null,
          count&&(!isProject||count>2)?h('small',{'aria-hidden':'true',text:isProject?'+'+(count-2):count}):null
        ].flat());
      if(key===today)button.setAttribute('aria-current','date');
      grid.append(button);
    }
    const entries=byDay.get(selected)||[];
    agenda.replaceChildren(h('h2',{text:dateFormat.format(new Date(selected))}));
    if(!entries.length&&revision!==null)agenda.append(h('p',{class:'mut',text:ui(copy.empty)}));
    for(const shift of entries)agenda.append(h('div',{class:'schedule-shift'},[
      h('time',{text:shift.start+' – '+shift.end}),h('strong',{text:shift.title}),
      ...(!isProject?formFieldDetails(getConfig(),shift).map(([key,value,type])=>h('span',{class:'mut'},[
        h('span',{text:key+' · '}),formFieldValue(moduleId,key,value,type)
      ])):[]),
      adminActions([['Chỉnh sửa','edit',()=>openShift(shift)],['Xóa','remove',()=>openShift(shift,true)]]),
      isProject?projectDetails(shift):null
    ]));
  }
  function projectDetails(shift){
    const minutes=timeInMinutes(shift.end)-timeInMinutes(shift.start);
    const hours=Math.floor(minutes/60),remainder=minutes%60;
    const duration=[hours?hours+' '+ui('giờ'):'',remainder?remainder+' '+ui('phút'):''].filter(Boolean).join(' ');
    const details=[
      [fieldName('duration'),duration],
      [fieldName('participants'),shift.participants],
      [fieldName('content'),shift.content],
      ...formFieldDetails(getConfig(),shift)
    ].filter(([,value])=>value);
    return h('dl',{class:'project-details'},details.map(([label,value,type])=>h('div',{},[
      h('dt',{text:label}),h('dd',{},[formFieldValue(moduleId,label,value,type)])
    ])));
  }
  function timeInMinutes(value){
    const [hours,minutes]=value.split(':').map(Number);
    return hours*60+minutes;
  }
  async function read(){
    if(loading||editor||document.visibilityState==='hidden')return;
    loading=true;
    try{
      const headers=revision===null?{}:{'If-None-Match':'"'+revision+'"'};
      const response=await appFetch(endpoint,{headers});
      if(response.status===304){status.textContent='';return;}
      const state=await response.json();
      if(!response.ok)throw Error(state.error||ui('Chưa tải được lịch.'));
      if(!editor){({shifts,revision}=state);draw();status.textContent='';}
    }catch(error){status.textContent=ui('Chưa tải được lịch.');}
    finally{loading=false;}
  }
  function openShift(shift,removeNow=false){
    if(revision===null)return;
    const originalRevision=revision;
    const box=modal(ui(shift?copy.edit:copy.add),'schedule-form');
    editor=box.node;
    const config=getConfig();
    const title=standardFormInput(moduleId,config,'title',shift?.title,120,true);
    const teamChoices=[...configuredTeams()];
    if(shift?.team&&!teamChoices.some(team=>team.id===shift.team))teamChoices.push({id:shift.team,name:shift.teamName||shift.team});
    const team=h('select',{required:''},[h('option',{value:'',text:ui('Chọn đội')}),
      ...teamChoices.map(({id,name})=>h('option',{value:id,text:name}))]);
    team.value=shift?.team||selectedTeam;
    const date=h('input',{type:'date',required:'',value:shift?.date||selected});
    const start=h('input',{type:'time',required:'',value:shift?.start||'09:00'});
    const end=h('input',{type:'time',required:'',value:shift?.end||'18:00'});
    const extras=formFieldInputs(config,shift,moduleId);
    const participants=isProject?standardFormInput(moduleId,config,'participants',shift?.participants,500):null;
    const content=isProject?standardFormInput(moduleId,config,'content',shift?.content,2000):null;
    const error=h('p',{class:'schedule-error',role:'alert'});
    const saveButton=h('button',{type:'button',class:'p',text:ui('Lưu'),onclick:()=>{
      if(![title,team,date,start,end].every(input=>input.reportValidity()))return;
      if(start.value>=end.value){error.textContent=ui('Giờ kết thúc phải sau giờ bắt đầu.');return;}
      const next={id:shift?.id||crypto.randomUUID(),team:team.value,date:date.value,title:title.value.trim(),start:start.value,end:end.value};
      if(isProject)Object.assign(next,{participants:participants.value.trim(),content:content.value.trim()});
      persist([...shifts.filter(item=>item.id!==next.id),next],next.date,next.team,next);
    }});
    box.body.append(labeled(fieldName('title'),title),labeled(fieldName('team'),team),labeled(fieldName('date'),date),
      labeled(fieldName('start'),start),labeled(fieldName('end'),end));
    if(isProject)box.body.append(labeled(fieldName('participants'),participants),labeled(fieldName('content'),content));
    box.body.append(...extras.map(({node})=>node),error);
    const cancel=h('button',{type:'button',text:ui('Hủy'),onclick:()=>box.node.close()});
    if(shift&&isLeader)box.footer.append(h('button',{type:'button',text:ui(copy.remove),onclick:()=>{
      if(confirm(ui(copy.confirm)))persist(shifts.filter(item=>item.id!==shift.id),selected);
    }}));
    box.footer.append(cancel,saveButton);
    let savingShift=false;
    box.node.addEventListener('cancel',event=>{if(savingShift)event.preventDefault();});
    box.node.addEventListener('close',()=>{editor=null;read();},{once:true});
    if(removeNow){if(confirm(ui(copy.confirm)))persist(shifts.filter(item=>item.id!==shift.id),selected);else box.node.close();}
    else title.focus();
    async function persist(next,nextDate,nextTeam=selectedTeam,updated){
      if(savingShift)return;
      savingShift=true;box.node.inert=true;error.textContent='';
      try{
        if(updated&&extras.length)updated.formValues=await collectFormFieldValues(extras);
        const response=await appFetch(endpoint,{method:'PUT',headers:{'If-Match':originalRevision,'Content-Type':'application/json'},body:JSON.stringify(next)});
        const state=await response.json();
        if(!response.ok)throw Error(state.error||ui('Chưa lưu được thay đổi.'));
        ({shifts,revision}=state);
        selectedTeam=nextTeam;
        selectDate(nextDate);
        box.node.close();
      }catch(err){error.textContent=err.message;}
      finally{box.node.inert=false;savingShift=false;}
    }
  }
  draw();read();
  window.addEventListener('focus',read);
  document.addEventListener('visibilitychange',read);
  setInterval(read,15000);
  return h('section',{class:'schedule',onformconfig:draw},[teamPicker,header,status,grid,agenda]);
}
