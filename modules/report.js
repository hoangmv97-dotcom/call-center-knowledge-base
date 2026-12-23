function renderOperationalReports(qualityAvailable){
  const teams=[['call-center','Hotline Team'],['outbound','Outbound Team']];
  const search=workspaceSearch('Tìm báo cáo theo tuần hoặc đội…',draw);
  const teamFilter=h('select',{'aria-label':ui('Lọc theo đội'),onchange:draw},[
    h('option',{value:'',text:ui('Tất cả đội')}),
    ...teams.map(([value,text])=>h('option',{value,text}))
  ]);
  const status=h('p',{class:'mut schedule-status',role:'status'});
  const list=h('div',{class:'report-list'});
  const reload=recordAction(ui('Tải lại báo cáo'),actionIcons.refresh,read);
  let reports=[],loaded=false;
  async function read(){
    reload.disabled=true;
    status.textContent=ui('Đang tải báo cáo…');
    const results=await Promise.allSettled(teams.map(async ([id,name])=>{
      const response=await appFetch('/api/quality-reports/'+id);
      if(!response.ok)throw Error();
      const {weeks,revision}=await response.json();
      return weeks.map(report=>({id,name,report,revision}));
    }));
    const complete=results.filter(result=>result.status==='fulfilled');
    reports=complete.flatMap(result=>result.value)
      .sort((a,b)=>b.report.week.localeCompare(a.report.week,'vi',{numeric:true}));
    loaded=complete.length>0;
    status.textContent=complete.length===teams.length?'':ui('Chưa tải được đầy đủ báo cáo.');
    reload.disabled=false;
    draw();
  }
  function draw(){
    const query=norm(search.input.value.trim());
    const matches=reports.filter(({id,name,report})=>(!teamFilter.value||id===teamFilter.value)&&
      norm(report.week+' '+name).includes(query));
    list.replaceChildren(...matches.map(({id,name,report,revision})=>{
      const href='/?'+new URLSearchParams({khu:'quality',team:id,week:report.week});
      const children=[h('h3',{text:report.week}),h('span',{class:'badge',text:name}),
        report.overall?h('span',{class:'badge',text:'UR% · '+report.overall.ur+'%'}):null,
        h('span',{class:'badge',text:report.agents.length+' '+ui('nhân sự')})];
      if(mayManage&&qualityAvailable())return h('article',{class:'card'},[
        h('a',{href},children),adminActions([
          ['Chỉnh sửa','edit',()=>location.assign(href+'&bao-cao=edit')],
          ['Xóa','remove',async()=>{
            if(!confirm('Xóa báo cáo “'+report.week+'” của '+name+' và điểm QA của tuần này trong cả QA và Report?'))return;
            try{
              const response=await appFetch('/api/quality-reports/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,deleteWeek:report.week})});
              if(!response.ok)throw Error((await response.json()).error);
              await read();
            }catch(err){status.textContent=err.message;}
          }]
        ])
      ]);
      return qualityAvailable()?h('a',{class:'card',href},children):h('article',{class:'card'},children);
    }));
    if(loaded&&!matches.length)list.append(h('p',{class:'hub-empty',text:ui('Không tìm thấy báo cáo phù hợp.')}));
  }
  read();
  return h('section',{onformconfig:draw},[h('div',{class:'sbar workspace-tools'},[search.node,teamFilter,reload,adminActions([['Thêm báo cáo','add',()=>location.assign('/?khu=quality&bao-cao=add&team='+encodeURIComponent(teamFilter.value||'call-center'))]])]),status,list]);
}
