function renderQualityReports(getConfig){
  const labelFor=key=>formFieldLabel('quality',getConfig(),key);
  const teams=[['call-center','Hotline Team'],['outbound','Outbound Team']];
  const canManage=mayManage;
  const labels={ur:'UR%',capacity:'Capacity',workload:'Workload',aht:'AHT Total (phút)',volume:'Lưu lượng'};
  const ratings=new Map([['good','Good'],['medium','Medium'],['bad','Bad']]);
  const ratingOptions=()=>[...ratings].map(([value,text])=>h('option',{value,text}));
  const number=new Intl.NumberFormat(currentPrefs.language==='en'?'en-GB':'vi-VN',{maximumFractionDigits:2});
  const format=(value,suffix='')=>value==null?'—':number.format(value)+suffix;
  const dateFormat=new Intl.DateTimeFormat(currentPrefs.language==='en'?'en-GB':'vi-VN',{dateStyle:'short',timeZone:'UTC'});
  const weekLabel=week=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(week))return week;
    const date=new Date(week+'T00:00:00Z');
    return Number.isFinite(+date)&&date.toISOString().slice(0,10)===week?dateFormat.format(date):week;
  };
  const blank=week=>({week,overall:null,channels:[],agents:[]});
  const icons={
    ...actionIcons,
    overall:'<path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>',
    workbook:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M11 9v12"/>',
  };
  const button=(name,onclick,icon)=>icon==='edit'||icon==='remove'?iconTool(name,icon,onclick):icon?
    h('button',{type:'button',class:'qa-action',onclick},[toolIcon(icons[icon]),h('span',{text:ui(name)})]):
    h('button',{type:'button',text:ui(name),onclick});
  const metric=(name,value)=>h('div',{class:'qa-metric'},[h('span',{text:ui(name)}),h('strong',{text:value})]);
  let team=teams[0]?.[0],selected='',weeks=[],revision='',reads=0;
  const teamBar=h('div',{class:'qa-teams',role:'group','aria-label':ui('Nhóm báo cáo')});
  const status=h('span',{role:'status'});
  const weekSelect=h('select',{'aria-label':ui('Báo cáo tuần'),onchange:()=>{selected=weekSelect.value;draw();}});
  const entryButton=button('Thêm tuần',()=>openEntry(),'add');
  const updateButton=button('Chỉnh sửa',()=>openEntry(current()),'edit');
  const deleteButton=button('Xóa',async()=>{
    const report=current();
    if(!report||!confirm('Xóa báo cáo “'+report.week+'” và điểm QA của tuần này trong cả QA và Report?'))return;
    try{await save({deleteWeek:report.week},team,revision);}catch(err){status.textContent=err.message;}
  },'remove');
  entryButton.classList.add('p');
  const renameButton=iconTool('Đổi Tên Báo Cáo','rename',renameReport);
  const toolbar=h('div',{class:'qa-toolbar sbar workspace-tools'},[
    h('strong',{text:ui('Báo cáo tuần')}),weekSelect,status,
    ...(canManage?[entryButton,updateButton,...(isLeader?[deleteButton]:[]),renameButton]:[])
  ]);
  const cards=h('div',{class:'qa-dashboard'});
  const finder=h('input',{type:'search',placeholder:ui('Tìm Agent Name…'),'aria-label':ui('Tìm Agent Name…'),oninput:drawRows});
  const stats=h('span',{class:'mut'}),rows=h('tbody');
  const table=h('section',{class:'qa-agents'},[
    h('div',{class:'qa-agents-head'},[
      h('h2',{text:ui('Danh sách điểm QA theo nhân sự')}),stats,
      h('div',{class:'qa-table-tools'},[finder])
    ]),
    h('div',{class:'qa-table-scroll'},[h('table',{'aria-label':ui('Danh sách điểm QA theo nhân sự')},[
      h('thead',{},[h('tr',{},['No.','Agent Name','QA Score','Xếp loại',...(canManage?['Thao tác']:[])].map(label=>h('th',{scope:'col',text:ui(label)})))]),rows
    ])])
  ]);
  const current=()=>weeks.find(row=>row.week===selected);
  const endpoint=(id=team)=>'/api/quality-reports/'+id;

  function openTeam(id,week=''){
    team=id;selected=week;weeks=[];revision='';
    finder.value='';
    draw();read();
  }
  for(const [id,label] of teams)teamBar.append(h('button',{type:'button','data-team':id,text:label,onclick:()=>{if(id!==team)openTeam(id);}}));

  async function read(){
    if(!team||document.hidden)return;
    const id=team,ticket=++reads;
    status.textContent=ui('Đang tải…');
    try{
      const response=await appFetch(endpoint(id));
      if(!response.ok)throw Error();
      const data=await response.json();
      if(ticket!==reads)return;
      receive(data);
      status.textContent='';
    }catch{if(ticket===reads)status.textContent=ui('Chưa tải được báo cáo.');}
  }
  function receive(data,preferred=selected){
    weeks=data.weeks;revision=data.revision;
    selected=weeks.some(row=>row.week===preferred)?preferred:weeks[0]?.week||'';
    draw();
  }
  function draw(){
    for(const el of teamBar.children)el.setAttribute('aria-pressed',String(el.dataset.team===team));
    weekSelect.replaceChildren(...(weeks.length?weeks.map(({week})=>h('option',{value:week,text:weekLabel(week)})):
      [h('option',{value:'',text:ui('Chưa có báo cáo tuần')})]));
    weekSelect.value=selected;
    const report=current(),data=report?.overall,channels=report?.channels||[];
    entryButton.disabled=!revision;
    updateButton.disabled=deleteButton.disabled=renameButton.disabled=!revision||!report;
    for(const [i,key] of ['agent','score','rating'].entries())table.querySelectorAll('th')[i+1].textContent=labelFor(key);
    for(const key of Object.keys(labels))labels[key]=labelFor(key);
    cards.replaceChildren(
      h('section',{class:'qa-kpi','aria-label':ui('Hiệu suất')},[
        h('span',{text:labelFor('ur')}),h('strong',{text:format(data?.ur,'%')}),
        h('div',{class:'qa-metrics'},[metric(labels.capacity,format(data?.capacity)),metric(labels.workload,format(data?.workload)),metric(labels.aht,format(data?.aht,'p'))])
      ]),
      h('div',{class:'qa-totals'},['volume','aht','workload'].map(key=>metric(labels[key],format(data?.[key])))),
      h('section',{class:'qa-channels'},[
        h('div',{class:'qa-channel-heading'},[h('h2',{text:labelFor('ur')+' · '+labelFor('channels')}),h('span',{text:ui('Tổng phân bổ')+' '+format(channels.reduce((sum,row)=>sum+row.percent,0),'%')})]),
        h('div',{class:'qa-channel-bar','aria-hidden':'true'},channels.map(({percent})=>h('span',{style:'width:'+percent+'%'}))),
        h('div',{class:'qa-channel-key'},channels.map(({name,percent})=>h('span',{text:name+' · '+format(percent,'%')})))
      ])
    );
    if(report&&getConfig()?.formFields?.length)cards.append(h('div',{class:'qa-totals'},
      formFieldDetails(getConfig(),report).map(([key,value,type])=>h('div',{class:'qa-metric'},[
        h('span',{text:key}),h('strong',{},[formFieldValue('quality',key,value,type)])
      ]))));
    drawRows();
    if(canManage&&revision&&!opened&&configReady){
      opened=true;
      if(entryParams.get('bao-cao')==='add')openEntry();
      if(report&&entryParams.get('week')===report.week&&entryParams.get('bao-cao')==='edit')openEntry(report);
    }
  }
  function drawRows(){
    const report=current(),agents=report?.agents||[];
    stats.textContent=number.format(agents.length)+' '+ui('nhân sự')+' · '+ui('TB QA')+' '+format(agents.length?agents.reduce((sum,row)=>sum+row.score,0)/agents.length:null,'%');
    const search=norm(finder.value);
    const matches=agents.map((agent,index)=>({...agent,index})).filter(agent=>norm(agent.name).includes(search));
    rows.replaceChildren(...(matches.length?matches.map(agent=>h('tr',{},[
      h('td',{text:agent.index+1}),h('td',{text:agent.name}),h('td',{text:format(agent.score,'%')}),
      h('td',{},[ratings.has(agent.rating)?
        h('span',{class:'qa-rating','data-rating':agent.rating,text:ratings.get(agent.rating)}):
        h('span',{class:'mut',text:ui('Chưa xếp loại')})]),
      ...(canManage?[h('td',{},[h('div',{class:'qa-agent-actions'},[
        button('Chỉnh sửa',()=>editAgent(report,agent),'edit'),isLeader?button('Xóa',()=>removeAgent(report,agent),'remove'):null
      ])])]:[])
    ])):[h('tr',{},[h('td',{colspan:canManage?5:4,text:ui(agents.length?'Không tìm thấy nhân sự.':'Chưa có điểm QA.')})])]));
    labelGridRows(rows.parentNode.tHead.rows[0],rows);
  }
  async function save(change,id,version){
    const response=await appFetch(endpoint(id),{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...change,revision:version})});
    const data=await response.json();
    if(!response.ok){
      if(response.status===409)read();
      throw Error(ui(data.error||'Chưa lưu được báo cáo.'));
    }
    if(id===team){reads++;receive(data,change.renameTo??change.week?.week??'');status.textContent='';}
  }
  function editor(title,controls,prepare,entry){
    const id=team;
    let version=revision;
    const issue=h('p',{role:'alert'});
    const feedback=h('p',{role:'status',class:'mut',hidden:''});
    let busy=false;
    const panel=modal(ui(title),'qa-edit',node=>{if(!busy)node.close();});
    const form=h('form',{onsubmit:event=>{event.preventDefault();saveButton.click();}},controls);
    panel.body.append(feedback,form,issue);
    const cancel=button('Hủy',()=>panel.node.close());
    const saveButton=button('Lưu',async()=>{
      if(busy||!form.reportValidity())return;
      busy=cancel.disabled=saveButton.disabled=true;
      form.inert=true;issue.textContent='';feedback.hidden=true;
      let reset=false;
      try{
        await save(await prepare(),id,version);
        if(entry){
          version=revision;
          entry.reset();
          feedback.textContent=ui('Đã lưu thay đổi.');
          feedback.hidden=false;
          reset=true;
        }else panel.node.close();
      }
      catch(error){issue.textContent=error.message;}
      finally{busy=cancel.disabled=saveButton.disabled=form.inert=false;}
      if(reset){panel.body.scrollTop=0;entry.week.focus({preventScroll:true});}
    });
    saveButton.classList.add('p');
    panel.node.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    if(entry){
      const fields=h('div',{class:'qa-entry-fields'});
      const tabs=h('div',{class:'qa-entry-tabs',role:'group','aria-label':ui('Nhập Dữ Liệu')});
      for(const view of entry.views){
        const tab=button(view.name,()=>{
          prepare=view.prepare;
          for(const item of tabs.children)item.setAttribute('aria-pressed',String(item===tab));
          fields.replaceChildren(...view.controls);
          issue.textContent='';
        },view.icon);
        tabs.append(tab);
      }
      form.append(tabs,labeled(labelFor('week'),entry.week),fields);
      tabs.firstElementChild.click();
      const exports=h('div',{class:'qa-entry-exports'});
      for(const [name,kind,icon] of [['Xuất Excel','xlsx','workbook'],['Xuất CSV','csv','export']]){
        const control=button(name,async()=>{
          const report=entry.exportWeek();
          if(!report)return;
          issue.textContent='';
          try{await exportReport(report,id,kind);}
          catch(error){issue.textContent=ui('Chưa xuất được dữ liệu. ')+error.message;}
        },icon);
        exports.append(control);
      }
      const updateExports=()=>{
        const report=entry.exportWeek();
        for(const control of exports.children){
          control.disabled=!report;
          control.title=report?.week||'';
        }
      };
      entry.week.addEventListener('input',updateExports);
      updateExports();
      panel.footer.append(exports);
    }
    panel.footer.append(cancel,saveButton);
  }
  function numeric(value,max,required=true){
    return h('input',{type:'number',min:0,max,step:'any',...(required?{required:''}:{}),value:value??''});
  }
  function overallInputs(){
    return Object.entries(labels).map(([key,label])=>{
      const input=numeric('',key==='ur'?1000:10000000,false);
      return {key,input,label:labeled(ui(label),input)};
    });
  }
  function parsePairs(text,max,limit=500){
    const lines=text.trim().split(/\r?\n/).filter(line=>line.trim());
    if(lines.length>limit)throw Error(ui('Danh sách quá dài.'));
    return lines.map((line,index)=>{
      const match=/^(.+?)[\t;,|]\s*(\d+(?:[.,]\d+)?)\s*%?$/.exec(line.trim());
      const name=match?.[1].trim();
      const value=match?Number(match[2].replace(',','.')):NaN;
      if(!name||name.length>max||!Number.isFinite(value)||value>100)throw Error(ui('Kiểm tra định dạng dòng')+' '+(index+1)+'.');
      return [name,value];
    });
  }
  function openEntry(existing){
    const week=h('input',{type:'text',required:'',maxlength:80,placeholder:ui('Ví dụ: Week 49 / 2026')});
    week.value=existing?.week||'';
    const weekKey=()=>week.value.trim();
    const savedWeek=()=>weeks.find(report=>report.week===weekKey());
    const targetWeek=()=>{
      const key=weekKey();
      if(!key)throw Error(ui('Nhập tên tuần báo cáo.'));
      return savedWeek()||blank(key);
    };
    const fields=overallInputs();
    const channels=h('textarea',{rows:4,placeholder:'Hotline | 60'});
    const agentInput=h('textarea',{rows:7,required:'',placeholder:'Tên Agent | 95'});
    let loadedWeek,extras=[];
    const extraBox=h('div',{class:'qa-entry-fields'});
    const fillOverall=()=>{
      const key=weekKey();
      if(loadedWeek===key)return;
      loadedWeek=key;
      const report=savedWeek();
      extras=formFieldInputs(getConfig(),report,'quality');
      extraBox.replaceChildren(...extras.map(field=>field.node));
      for(const {key,input} of fields)input.value=report?.overall?.[key]??'';
      channels.value=report?.channels.map(row=>row.name+' | '+row.percent).join('\n')||'';
    };
    fillOverall();
    week.addEventListener('input',fillOverall);
    const overall={
      name:'Overall',icon:'overall',
      controls:[...fields.map(({label})=>label),labeled(labelFor('channels')+' | Tỷ lệ % (mỗi kênh một dòng)',channels),extraBox],
      prepare:async()=>{
        const values=fields.filter(({input})=>input.value!=='');
        if(values.length&&values.length!==fields.length)throw Error(ui('Nhập đủ chỉ số tổng hoặc để trống cả nhóm chỉ số.'));
        const pairs=parsePairs(channels.value,80,30).map(([name,percent])=>({name,percent}));
        if(pairs.reduce((sum,row)=>sum+row.percent,0)>100.000001)throw Error(ui('Tổng phân bổ không được vượt 100%.'));
        return {week:{...targetWeek(),formValues:await collectFormFieldValues(extras),
          overall:values.length?Object.fromEntries(values.map(({key,input})=>[key,input.valueAsNumber])):null,channels:pairs}};
      }
    };
    const agent={
      name:'Agent',icon:'import',controls:[labeled(ui('Tên Agent | Điểm QA % (mỗi người một dòng)'),agentInput)],
      prepare:()=>{
        const report=targetWeek(),imported=parsePairs(agentInput.value,120);
        if(!imported.length)throw Error(ui('Chưa có điểm QA.'));
        const agents=new Map(report.agents.map(row=>[row.name.toLocaleLowerCase('vi'),row]));
        for(const [name,score] of imported){
          const key=name.toLocaleLowerCase('vi'),previous=agents.get(key);
          agents.set(key,{...previous,id:previous?.id||crypto.randomUUID(),name,score});
        }
        return {week:{...report,agents:[...agents.values()]}};
      }
    };
    const exportWeek=()=>weekKey()?savedWeek():current();
    const reset=()=>{
      agentInput.value='';
      week.value='';
      week.dispatchEvent(new Event('input'));
    };
    editor('Nhập Dữ Liệu',[],null,{week,exportWeek,reset,views:[overall,agent]});
  }
  function renameReport(){
    const report=current();
    if(!report)return;
    const name=h('input',{type:'text',required:'',maxlength:80,value:report.week});
    editor('Đổi Tên Báo Cáo',[labeled(ui('Tên báo cáo tuần'),name)],()=>{
      const next=name.value.trim();
      if(!next)throw Error(ui('Kiểm tra tên báo cáo tuần.'));
      return {renameFrom:report.week,renameTo:next};
    });
  }
  function editAgent(report,agent){
    const name=h('input',{required:'',maxlength:120,value:agent?.name||''});
    const scoreInput=numeric(agent?.score,100);
    const rating=h('select',{},[h('option',{value:'',text:ui('Chưa xếp loại')}),...ratingOptions()]);
    rating.value=agent?.rating||'';
    editor(agent?'Chỉnh sửa':'Thêm Agent',[
      labeled(labelFor('agent'),name),labeled(labelFor('score')+' (%)',scoreInput),labeled(labelFor('rating'),rating)
    ],()=>{
      if(!name.value.trim())throw Error(ui('Nhập tên Agent.'));
      const row={id:agent?.id||crypto.randomUUID(),name:name.value.trim(),score:scoreInput.valueAsNumber,
        ...(rating.value?{rating:rating.value}:{})};
      const agents=agent?report.agents.map(old=>old.id===agent.id?row:old):[...report.agents,row];
      return {week:{...report,agents}};
    });
  }
  async function removeAgent(report,agent){
    if(!confirm(ui('Xóa điểm QA của Agent này?')))return;
    try{await save({week:{...report,agents:report.agents.filter(row=>row.id!==agent.id)}},team,revision);}
    catch(error){status.textContent=error.message;}
  }
  async function exportReport(report,id,kind){
    const distinctTeam=teams.find(([key])=>key===id)[1];
    const safeWeek=report.week.replace(/[^\p{L}\p{N}._-]+/gu,'-');
    const filename='qa-'+id+'-'+safeWeek+'.'+kind;
    const lines=[
      ['Team',distinctTeam],['Tuần',report.week],
      ...Object.entries(labels).map(([key,label])=>[label,report.overall?.[key]??'']),
      ...formFieldDetails(getConfig(),report).map(([key,value])=>[key,value||'']),
      [],['Kênh','Tỷ lệ %'],...report.channels.map(row=>[row.name,row.percent]),
      [],['No.','Agent Name','QA Score (%)',ui('Xếp loại')],
      ...report.agents.map((row,index)=>[index+1,row.name,row.score,ratings.get(row.rating)||''])
    ];
    if(kind==='xlsx'){
      const X=await loadXLSX(),book=X.utils.book_new();
      X.utils.book_append_sheet(book,X.utils.aoa_to_sheet(lines),'Quality Assurance');
      downloadFile(filename,X.write(book,{type:'array',bookType:'xlsx',compression:true}),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return;
    }
    const cell=value=>{
      const safe=typeof value==='string'&&/^(?:[\t\r\n]|\s*[=+@-])/.test(value)?"'"+value:String(value);
      return '"'+safe.replace(/"/g,'""')+'"';
    };
    downloadFile(filename,'\ufeff'+lines.map(line=>line.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
  }
  let opened=false,configReady=false;
  const requestedTeam=entryParams.get('team');
  if(teams.some(([id])=>id===requestedTeam))team=requestedTeam;
  openTeam(team,entryParams.get('week')||'');
  return h('section',{class:'qa-dashboard','aria-label':'Quality Assurance',onformconfig:()=>{configReady=true;draw();}},[teamBar,toolbar,cards,table]);
}
