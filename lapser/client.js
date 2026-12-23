// Only records in Outbound → Always On Project use survey navigation.
projectSurvey=(()=>{
  'use strict';
  /*SURVEY_LOGIC*/
  const lapserId='0435294b-e929-41f3-92bb-683c2b89b9d3';
  const slug=value=>norm(value).trim().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  function matches(item){
    if(!outboundWorkspace||!item||!isOutboundModule(item.tab))return false;
    return slug(DATA.tabs[item.tab]?.l).replaceAll('-','')==='alwaysonproject' ||
      DATA.items.some(row=>row.tab===item.tab&&row.id===lapserId);
  }
  function resolve(key){
    if(!key||!outboundWorkspace)return null;
    const projects=DATA.items.filter(matches);
    return projects.find(p=>p.id===(key==='lapser'?lapserId:key)) ||
      projects.find(p=>slug(p.title)===key);
  }
  let current=null;
  function route(value,push=false){
    const url=new URL(location.href);
    if(value)url.searchParams.set('survey',value);
    else url.searchParams.delete('survey');
    if(url.href!==location.href)window.history[push?'pushState':'replaceState'](null,'',url);
  }
  function leave(update=true){
    if(!current)return;
    current.dispose();current=null;
    if(update)route('');
    resetModuleScroll();
  }
  function open(project,push=true){
    if(!matches(project))return;
    leave(false);
    if(project.tab!==tab)selectTab(project.tab,false);
    current=mount(project);
    current.open();
    if(push)route(project.id===lapserId?'lapser':project.id,true);
  }
  window.addEventListener('popstate',()=>{
    const project=resolve(new URL(location.href).searchParams.get('survey'));
    if(project)open(project,false);else leave(false);
  });
  const text=(tag,value,cls='')=>h(tag,{class:cls,text:String(value??'')});
  const button=(label,onclick,primary=false)=>h('button',{type:'button',text:label,onclick,...(primary?{class:'p'}:{})});
  const tools=(...items)=>h('div',{class:'row workspace-tools',style:'align-items:center'},items);
  const input=(placeholder,value='')=>h('input',{placeholder,value});
  const select=items=>h('select',{},items.map(([value,label])=>h('option',{value,text:label})));
  const optionList=items=>items.map(v=>[v,v]);
  const closeButton=m=>button('Hủy',()=>m.close());
  const status=l=>l.completed?'Hoàn thành':l.status||'Chưa gọi';
  function table(head,rows) {
    const cell=(tag,x)=>x instanceof Node?h(tag,{},[x]):text(tag,x);
    return h('div',{class:'table-scroll'},[h('table',{class:'x-table',style:head.length>4?'min-width:56rem':head.length>2?'min-width:36rem':''},[
      h('thead',{},[h('tr',{},head.map(x=>cell('th',x)))]),
      h('tbody',{},rows.map(row=>h('tr',{},row.map(x=>cell('td',x)))))
    ])]);
  }
  function mount(project){
    const id=project.id;
    const storageKey=(id===lapserId?'vitadairy.lapser.':'vitadairy.awo.')+id+'.v1';
    const filename=project.title.replace(/[^\p{Letter}\p{Number}_. -]+/gu,'-')||'Survey';
    const main=document.querySelector('main.main');
    const original=Array.from(main.children);
    for(const node of original)node.hidden=true;
    const pages=[];
    const abort=new AbortController();
    function dispose(){
      abort.abort();
      while(pages.length){
        const page=pages.pop();
        page.node.remove();
        page.onClose?.();
      }
      for(const node of original)node.hidden=false;
      if(window.SurveySync===api.SurveySync)delete window.SurveySync;
    }
    function screen(title){
      const previous=pages.at(-1);
      if(previous){
        previous.scroll=window.scrollY;
        previous.focus=document.activeElement;
        previous.node.remove();
      }
      function close(){
        if(pages.at(-1)!==page)return;
        if(!previous){leave();return}
        pages.pop();node.remove();main.append(previous.node);
        page.onClose?.();
        window.scrollTo(0,previous.scroll);
        if(previous.focus?.isConnected)previous.focus.focus({preventScroll:true});
      }
      const heading=h('h2',{text:title,tabindex:'-1'});
      const body=h('div',{class:'work-body',style:'overscroll-behavior:auto'}),footer=h('div',{class:'work-actions'});
      const back=button(previous?'Quay lại':'Quay lại '+DATA.tabs[project.tab].l,close);
      back.prepend(toolIcon('<path d="M19 12H5m7-7-7 7 7 7"/>'));
      const controls=h('div',{class:'survey-controls'});
      const node=h('section',{'aria-label':title},[
        h('div',{class:'module-header'},[h('div',{class:'mh workspace-header'},[heading]),tools(back),controls]),
        h('div',{class:'module-body'},[
          h('div',{class:'card'},[body,footer])
        ])
      ]);
      const page={node,body,footer,close,controls};
      pages.push(page);main.append(node);
      resetModuleScroll();heading.focus({preventScroll:true});
      return page;
    }
    const state={leads:[]}, selected=new Set(), tabId=crypto.randomUUID();
    let dashboard, message, redraw, editor, dirty=false, snapshot;
    function showToast(value){
      if(message?.isConnected)message.textContent=value;
      else notice(value);
    }
    const storage={
      getItem(key){snapshot=localStorage.getItem(key);return snapshot},
      setItem(key,value){
        if(localStorage.getItem(key)!==snapshot){dirty=true;throw new Error('Stale data')}
        localStorage.setItem(key,value);snapshot=value;dirty=false;
      }
    };
    const api=createSurveyLogic({state,columns:()=>state.fields.map(f=>f.key),headerKey:label=>headerKey(label,state.fields),
      allowedFields:()=>[...state.fields.map(f=>f.key),'notes','status','completed','answerLabels','lastSet'],
      storageKey,storage,showToast,render:()=>redraw?.()});
    function refreshState(){
      if(dirty)return;
      api.loadState();
      if(!Array.isArray(state.questionSets)||!state.questionSets.length){
        const existing=Array.isArray(state.questions)?state.questions:structuredClone(initialQuestions);
        state.questionSets=[{id:'default',name:'Khảo sát '+project.title,questions:existing}];
        state.activeSetId='default';
      }
      delete state.questions;
      if(!Array.isArray(state.fields)||!state.fields.some(f=>f.key==='phone'))state.fields=structuredClone(defaults);
    }
    window.addEventListener('storage',e=>{
      if(e.key!==storageKey||dirty)return;
      refreshState();redraw?.();
    },{signal:abort.signal});
    const isLocked=l=>state.locks[l.id]?.expiresAt>Date.now();
    const agents=()=>[...new Set([...state.extraAgents,...state.leads.map(l=>l.agent)].filter(Boolean))];
    const errorNode=()=>h('p',{class:'panel-error',role:'alert'});
    const history=()=>{
      const m=screen('Lịch sử phân công');
      const lookup=new Map(state.leads.map(l=>[l.id,l.name]));
      const modes={'manual':'Thủ công','round-robin':'Luân phiên',weighted:'Trọng số',import:'Nhập dữ liệu',sync:'Đồng bộ'};
      m.body.append(state.assignmentHistory.length?table(['Thời gian','Khách hàng','Từ','Đến','Cách gán'],
        state.assignmentHistory.slice().reverse().map(a=>[new Date(a.timestamp).toLocaleString('vi-VN'),
          lookup.get(a.leadId)||a.leadId,a.fromAgent||'—',a.toAgent||'—',modes[a.mode]||a.mode])):
        text('p','Chưa có lần phân công nào.','mut'));
      m.footer.append(button('Quay lại danh sách',m.close));
    };
    /*SURVEY_TEMPLATE*/
    function openQuickAssign(targets,manual=false){
      if(!targets.length){showToast('Chưa có khách hàng phù hợp để phân công.');return}
      const m=screen(manual?'Gán Agent':'Assign nhanh'), err=errorNode(), preview=h('div');
      const source=h('textarea',{rows:5,placeholder:'Một Agent mỗi dòng. Có thể thêm trọng số sau dấu |'});
      source.value=agents().map(a=>a+(state.agentWeights[a]?' | '+state.agentWeights[a]:'')).join('\n');
      const single=input('Nhập hoặc chọn Agent',manual?targets[0].agent||'':'');
      const list=h('datalist',{id:'lapser-agents'},agents().map(value=>h('option',{value})));
      single.setAttribute('list',list.id);
      const ids=targets.map(l=>l.id);
      let plan=[],weights={},names=[];
      function compute(){
        err.textContent='';preview.replaceChildren();plan=[];
        const lines=source.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        weights=Object.create(null);
        for(const line of lines){
          const [name,w='1',extra]=line.split('|').map(x=>x.trim());
          if(!name||extra!==undefined||!Number.isFinite(+w)||+w<=0||Object.hasOwn(weights,name)){
            err.textContent='Kiểm tra tên trùng và trọng số. Mỗi trọng số phải lớn hơn 0.';return;
          }
          weights[name]=Number(w);
        }
        names=Object.keys(weights);
        const before=state.agentWeights;
        state.agentWeights=weights;
        try{plan=api.computeQuickAssignPlan(ids,names)}
        finally{state.agentWeights=before}
        const counts=new Map();
        for(const x of plan)counts.set(x.toAgent,(counts.get(x.toAgent)||0)+1);
        preview.append(text('p',plan.length+' / '+targets.length+' khách có thể gán. Bỏ qua các dòng đang khóa.','mut'));
        if(names.length)preview.append(table(['Agent','Trọng số','Số khách'],names.map(n=>[n,weights[n],counts.get(n)||0])));
      }
      if(manual)m.body.append(text('strong',targets[0].name),labeled('Agent',single),list);
      else{
        m.body.append(labeled('Danh sách Agent',source),text('small','Mỗi dòng một tên. Ví dụ An | 2 và Bình | 1 trên hai dòng. Mặc định chia đều.','mut'),preview);
        source.oninput=compute;compute();
      }
      m.body.append(err);
      m.footer.append(closeButton(m),button('Gán ngay',()=>{
        if(manual){
          const name=single.value.trim();
          if(!api.updateLeadAgent(ids[0],name)){err.textContent='Khách đang được xử lý.';return}
        }else{
          if(!plan.length){err.textContent='Kiểm tra danh sách Agent và khách có thể gán.';return}
          state.agentWeights=weights;state.extraAgents=names;
          api.confirmQuickAssign(plan);
        }
        selected.clear();m.close();redraw();
      },true));
    }
    function openLeadScript(leadId){
      refreshState();
      const lead=state.leads.find(l=>l.id===leadId);
      if(!lead||editor)return;
      const lockOwner=(lead.agent||'Agent')+'@'+tabId;
      if(!api.acquireLeadLock(leadId,lockOwner)){showToast('Khách này đang được xử lý ở cửa sổ khác.');return}
      const m=editor=screen(project.title+' · '+lead.name),error=errorNode();
      const notes=h('textarea',{rows:3,placeholder:'Ghi chú cuộc gọi'});
      notes.value=lead.notes||'';
      const result=select(optionList(['Chưa gọi','Không liên lạc được','Hẹn gọi lại','Từ chối','Hoàn thành']));
      result.value=status(lead);
      const values=Object.hasOwn(state.answers,leadId)?state.answers[leadId]:lead.answers;
      const set=activeSet(),questions=set.questions;
      const answers=questions.map(({key,choices})=>{
        const v=String(values?.[key]??'');
        if(!choices.length){
          const area=h('textarea',{rows:2,placeholder:'Nhập câu trả lời'});
          area.value=v;return area;
        }
        const pick=select([['','Chọn đáp án'],...optionList([...new Set([...choices,...(v?[v]:[])])])]);
        pick.value=v;return pick;
      });
      m.body.append(text('strong',lead.phone+' · '+lead.batch+' · '+(lead.agent||'Chưa phân công')));
      const extra=state.fields.filter(f=>lead[f.key]).map(f=>[f.label,lead[f.key]]);
      if(extra.length)m.body.append(h('details',{},[h('summary',{text:'Thông tin khách hàng'}),table(['Trường','Giá trị'],extra)]));
      m.body.append(text('h3',set.name));
      for(const [i,q] of questions.entries())m.body.append(labeled((i+1)+'. '+q.label,answers[i]));
      if(!questions.length)m.body.append(text('p','Chưa có câu hỏi. Bạn vẫn có thể ghi nhận kết quả và ghi chú.','mut'));
      m.body.append(labeled('Kết quả cuộc gọi',result),labeled('Ghi chú',notes),error);
      const key=JSON.stringify([lead.answers,lead.notes,lead.status,lead.agent]);
      m.footer.append(closeButton(m),button('Lưu kết quả',()=>{
        refreshState();
        const item=state.leads.find(l=>l.id===leadId);
        if(!item||key!==JSON.stringify([item.answers,item.notes,item.status,item.agent])||
            !api.acquireLeadLock(leadId,lockOwner)){
          error.textContent='Khách đã được cập nhật hoặc đang được xử lý. Hãy sao chép ghi chú trước khi mở lại.';return
        }
        item.lastSet=set.name;
        item.answers={...values,...Object.fromEntries(questions.map((q,i)=>[q.key,answers[i].value.trim()]))};
        item.answerLabels={...lead.answerLabels,...Object.fromEntries(questions.map(q=>[q.key,q.label]))};
        item.notes=notes.value.trim();item.completed=result.value==='Hoàn thành';item.status=result.value;
        if(Object.hasOwn(state.answers,leadId))state.answers[leadId]=item.answers;
        if(Object.hasOwn(state.notes,leadId))state.notes[leadId]=item.notes;
        item.updatedAt=new Date().toISOString();
        if(!api.saveState()){error.textContent='Chưa lưu được kết quả. Hãy sao chép câu trả lời trước khi rời trang.';return}
        m.close();showToast('Đã lưu kết quả cuộc gọi.');
      },true));
      const unlock=e=>{if(!e?.persisted)api.releaseLeadLock(leadId,lockOwner)};
      window.addEventListener('pagehide',unlock);
      m.onClose=()=>{
        window.removeEventListener('pagehide',unlock);
        unlock();editor=null;redraw();
      };
    }

    function exportFilteredCSV(items){
      if(!items.length){showToast('Không có khách hàng để xuất.');return}
      const questions=new Map();
      for(const set of state.questionSets){
        for(const q of set.questions)questions.set(q.key,state.questionSets.length>1?set.name+' · '+q.label:q.label);
      }
      for(const lead of items){
        for(const k of Object.keys(lead.answers||{}))if(!questions.has(k))questions.set(k,lead.answerLabels?.[k]||k);
      }
      const rows=[state.fields.map(f=>f.label).concat(['Kết quả','Ghi chú cuộc gọi','Cập nhật','Bộ câu hỏi gần nhất'],[...questions.values()])];
      for(const l of items)rows.push([...state.fields.map(f=>l[f.key]),status(l),l.notes,l.updatedAt,l.lastSet,...Array.from(questions.keys(),q=>l.answers?.[q])]);
      csvFile(filename+'-'+new Date().toISOString().slice(0,10)+'.csv',rows);
    }

    function show(){
      if(dashboard)return;
      refreshState();
      const m=dashboard=screen(project.title+' · Khảo sát');
      message=h('p',{class:'mut',role:'status'});
      const query=input('Tên hoặc điện thoại'),agent=h('select'),batch=h('select');
      query.type='search';query.size=15;query.style.width='100%';
      const result=select([['','Tất cả kết quả'],...optionList(['Chưa gọi','Không liên lạc được','Hẹn gọi lại','Từ chối','Hoàn thành'])]);
      const summary=text('p','','mut'),grid=h('div'),page=text('span','','mut');
      let visible=[],offset=0;
      const pageSize=30;
      const clear=button('Bỏ chọn',()=>{selected.clear();redraw()});
      const assign=actionButton('Assign nhanh','fields',()=>openQuickAssign(
        visible.filter(l=>selected.size?selected.has(l.id):!l.agent&&!l.completed)),'p');
      const prev=button('Trước',()=>{offset-=pageSize;redraw()});
      const next=button('Tiếp',()=>{offset+=pageSize;redraw()});
      const sets=h('select',{'aria-label':'Bộ câu hỏi'}),count=text('span','','badge');
      sets.onchange=()=>{
        state.activeSetId=sets.value;
        if(api.saveState())showToast('Đang dùng '+activeSet().name+'.');
        redraw();
      };
      m.controls.append(h('div',{class:'r2'},[labeled('Bộ câu hỏi',sets),
        tools(count,actionButton('Tạo bộ câu hỏi','add',()=>configure('questions',true),'p'),
          actionButton('Chỉnh sửa bộ câu hỏi','edit',()=>configure('questions')))]),
        h('hr',{style:'border:0;border-top:1px solid var(--bd)'}),tools(actionButton('Tải mẫu CSV','export',template),actionButton('Import CSV / Dán Data','import',importDialog),assign,clear,
        actionButton('Xuất CSV','export',()=>exportFilteredCSV(visible))),
        h('div',{class:'check-grid'},[labeled('Khách hàng',query),labeled('Batch',batch),labeled('Agent',agent),labeled('Kết quả',result)]));
      m.body.append(summary,grid,tools(prev,page,next),message,
        text('small','Dữ liệu lưu trên trình duyệt này. Khi chưa chọn dòng, Assign nhanh chỉ chia khách chưa gán và chưa hoàn thành trong bộ lọc.','mut'));
      m.footer.append(actionButton('Quản lý trường','fields',()=>configure('fields')),actionButton('Lịch sử phân công','refresh',history));
      function replaceChoices(node,items){
        const old=node.value;
        node.replaceChildren(...items.map(([value,label])=>h('option',{value,text:label})));
        if(items.some(([v])=>v===old))node.value=old;
      }
      function draw(){
        if(abort.signal.aborted)return;
        replaceChoices(sets,state.questionSets.map(s=>[s.id,s.name]));
        sets.value=activeSet().id;
        count.textContent=activeSet().questions.length+' câu hỏi';
        replaceChoices(agent,[['','Tất cả Agent'],[':unassigned','Chưa phân công'],...optionList(agents())]);
        replaceChoices(batch,[['','Tất cả Batch'],...optionList([...new Set(state.leads.map(l=>l.batch))])]);
        const term=norm(query.value.trim());
        visible=state.leads.filter(l=>(!term||norm([l.phone,l.name,l.batch,l.agent].join(' ')).includes(term))&&
          (!batch.value||l.batch===batch.value)&&(!agent.value||(agent.value===':unassigned'?!l.agent:l.agent===agent.value))&&
          (!result.value||status(l)===result.value));
        const available=new Set(visible.map(l=>l.id));
        for(const id of selected)if(!available.has(id))selected.delete(id);
        offset=Math.max(0,Math.min(offset,Math.floor((visible.length-1)/pageSize)*pageSize));
        const all=h('input',{type:'checkbox','aria-label':'Chọn tất cả kết quả lọc'});
        all.checked=selected.size===visible.length&&visible.length>0;
        all.indeterminate=selected.size>0&&!all.checked;
        all.onchange=()=>{selected.clear();if(all.checked)for(const l of visible)selected.add(l.id);draw()};
        const displayed=visible.slice(offset,offset+pageSize);
        const rows=displayed.map(l=>{
          const box=h('input',{type:'checkbox','aria-label':'Chọn '+l.name});
          box.checked=selected.has(l.id);
          box.onchange=()=>{if(box.checked)selected.add(l.id);else selected.delete(l.id);draw()};
          const locked=isLocked(l);
          const edit=button(l.agent||'Gán Agent',()=>openQuickAssign([l],true));
          edit.disabled=locked;
          const openKey=state.fields.some(f=>f.key==='name')?'name':'phone';
          return [box,...state.fields.map(({key})=>key==='agent'?edit:key===openKey?
            button(l[key]||l.phone,()=>openLeadScript(l.id)):l[key]||'—'),
            text('span',locked?'Đang xử lý':status(l),'badge')];
        });
        clear.hidden=!selected.size;assign.disabled=!visible.length;
        summary.textContent=visible.length+' / '+state.leads.length+' khách · '+visible.filter(l=>l.completed).length+
          ' hoàn thành · '+selected.size+' đã chọn';
        all.disabled=!visible.length;
        const results=table([all,...state.fields.map(f=>f.label),'Kết quả'],rows);
        results.querySelectorAll('tbody tr').forEach((row,i)=>{
          row.style.cursor='pointer';
          row.onclick=e=>{
            if(!e.target.closest('button,input')&&e.target.closest('td')!==row.cells[0])openLeadScript(displayed[i].id);
          };
        });
        grid.replaceChildren(results);
        if(!rows.length)grid.append(text('p',state.leads.length?'Không có khách phù hợp.':'Chọn Import CSV / Dán Data để thêm khách hàng.','mut'));
        prev.disabled=!offset;next.disabled=offset+pageSize>=visible.length;
        prev.hidden=next.hidden=visible.length<=pageSize;
        page.textContent=visible.length>pageSize?(offset+1)+'–'+(offset+rows.length)+' / '+visible.length:'';
      }
      redraw=draw;
      for(const node of [query,agent,batch,result])node.oninput=()=>{offset=0;selected.clear();draw()};
      const timer=setInterval(()=>{
        if(Object.values(state.locks).some(lock=>lock.expiresAt<=Date.now())){
          for(const [key,lock] of Object.entries(state.locks))if(lock.expiresAt<=Date.now())delete state.locks[key];
          draw();
        }
      },1000);
      m.onClose=()=>{clearInterval(timer);selected.clear();redraw=null};
      draw();
    }
    return {open:show,dispose};
  }
  return {matches,resolve,open,leave,active:()=>Boolean(current)};
})();
