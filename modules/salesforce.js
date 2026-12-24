// Standalone browser data. No Salesforce entries belong in the shared Hotline dataset.
function salesforceModel(){
  const defaults=['Case Reason','Sub Reason','Sub Reason Detail','Subject','Explaination'];
  const fields=defaults.slice();
  const fold=value=>norm(value).trim().replace(/\s+/g,' ');
  const key=value=>fold(value).replace(/[^a-z0-9]/g,'');
  const aliases=defaults.map(label=>[key(label)]);
  aliases[4].push('dinhnghiakw','explanation','kw','dinhnghia','keyword','definition','definitionkw','keywords');
  // Keep the four lookup outputs and search column in stable positions.
  function validateFields(labels){
    if(!Array.isArray(labels)||labels.length<defaults.length)throw Error('Thiếu trường tra cứu.');
    const used=new Set();
    for(const [i,label] of labels.entries()){
      const id=typeof label==='string'?key(label):'';
      if(!id||label.length>100||['proto','prototype','constructor'].includes(id))
        throw Error('Tên trường cần có chữ hoặc số và không quá 100 ký tự.');
      if(used.has(id)||aliases.some((names,j)=>i!==j&&names.includes(id)))
        throw Error('Tên trường đã tồn tại hoặc trùng tên trường tra cứu.');
      used.add(id);
    }
  }
  function changeField(rows,index,name){
    if(!Number.isInteger(index)||index<0||index>fields.length)throw Error('Trường không hợp lệ.');
    const next=fields.slice();
    if(name===null){
      if(index<defaults.length||index===fields.length)throw Error('Không thể xóa trường tra cứu cố định.');
      next.splice(index,1);
    }else next[index]=name.trim();
    validateFields(next);
    if(name===null)for(const row of rows)row.cells.splice(index,1);
    else if(index===fields.length)for(const row of rows)row.cells.push('');
    fields.splice(0,fields.length,...next);
  }
  function changeRecord(rows,row,values){
    // Use the original row, even for duplicate keywords and filtered results.
    const index=row===null?-1:rows.indexOf(row);
    if(row!==null&&index<0)throw Error('Bản ghi đã thay đổi. Hãy mở lại.');
    const next=rows.slice();
    if(values===null){
      if(index<0)throw Error('Chọn bản ghi cần xóa.');
      next.splice(index,1);
    }else{
      if(values.length!==fields.length)throw Error('Danh sách trường đã thay đổi.');
      const cells=values.map(value=>value.trim());
      if(!cells[0]||!cells[4])throw Error('Cần '+fields[0]+' và '+fields[4]+'.');
      const record={cells,keyword:fold(cells[4])};
      if(index<0)next.unshift(record);
      else next[index]=record;
    }
    return next;
  }
  function parse(text){
    let items;
    try{items=JSON.parse(text.trim())}catch{throw Error('JSON không hợp lệ. Kiểm tra dấu ngoặc và dấu phẩy.')}
    if(!Array.isArray(items))throw Error('Dữ liệu phải là một mảng JSON gồm các dòng tra cứu.');
    const columns=fields.map((name,i)=>[key(name),...(aliases[i]||[])]);
    return items.map((item,i)=>{
      const fail=msg=>{throw Error('Dòng '+(i+1)+' – '+msg)};
      if(!item||typeof item!=='object'||Array.isArray(item))fail('Cần một đối tượng JSON.');
      const values=new Map(Object.entries(item).map(([k,v])=>[key(k),v]));
      const cells=columns.map((names,j)=>{
        const value=values.get(names.find(k=>values.has(k)))??'';
        if(!['string','number'].includes(typeof value))fail(fields[j]+' phải là chữ hoặc số.');
        return String(value).trim();
      });
      if(!cells[0]||!cells[4])fail('Cần '+fields[0]+' và '+fields[4]+'.');
      return {cells,keyword:fold(cells[4])};
    });
  }
  const serialize=rows=>JSON.stringify(rows.map(({cells})=>Object.fromEntries(fields.map((k,i)=>[k,cells[i]]))),null,2);
  let savedCategories=[];
  const categories=rows=>[...new Set([...savedCategories,...rows.map(r=>r.cells[0])])].sort((a,b)=>a.localeCompare(b,'vi'));
  function search(rows,value,category){
    const term=fold(value);
    const matches=rows.filter(r=>(!category||r.cells[0]===category)&&r.keyword.includes(term));
    const exact=term&&matches.find(r=>r.keyword===term);
    const suggestions=term?matches.slice(0,8):[];
    if(exact&&suggestions[0]!==exact){
      const i=suggestions.indexOf(exact);
      if(i>=0)suggestions.splice(i,1);
      suggestions.unshift(exact);
      suggestions.splice(8);
    }
    return {matches,suggestions,selected:exact||(matches.length===1?matches[0]:null)};
  }
  const storageKey='vitadairy.salesforce.v1';
  // A single write keeps labels and values together even when the table is empty.
  function changeCategory(rows,original,name,destination=''){
    const names=categories(rows);
    if(original!==null&&!names.includes(original))throw Error('Danh mục không còn tồn tại.');
    if(name===null){
      if(!original)throw Error('Chọn danh mục cần xóa.');
      if(rows.some(r=>r.cells[0]===original)&&(!names.includes(destination)||destination===original))
        throw Error('Chọn danh mục khác để giữ lại các bản ghi.');
    }else{
      name=name.trim();
      if(!name)throw Error('Nhập tên danh mục.');
      if(names.some(n=>n!==original&&n.toLocaleLowerCase('vi')===name.toLocaleLowerCase('vi')))
        throw Error('Tên danh mục đã tồn tại.');
    }
    const next=names.filter(n=>n!==original);
    if(name!==null)next.push(name);
    const updated=rows.map(row=>row.cells[0]===original?
      {...row,cells:[name??destination,...row.cells.slice(1)]}:row);
    return encode(updated,next);
  }
  function encode(rows,names=savedCategories){
    if(!names.length&&JSON.stringify(fields)===JSON.stringify(defaults))return serialize(rows);
    return JSON.stringify({version:2,fields,categories:names,rows:rows.map(row=>row.cells)});
  }
  function read(){
    let raw=null;
    try{
      raw=localStorage.getItem(storageKey);
      let rows;
      savedCategories=[];
      if(raw===null||raw.trimStart().startsWith('[')){
        fields.splice(0,fields.length,...defaults);
        rows=parse(raw??'[]');
      }else{
        const state=JSON.parse(raw);
        if(state?.version!==2||!Array.isArray(state.rows))throw Error();
        validateFields(state.fields);
        if(state.categories!==undefined){
          if(!Array.isArray(state.categories)||!state.categories.every(x=>typeof x==='string'&&x.trim()))throw Error();
          savedCategories=state.categories;
        }
        rows=state.rows.map(cells=>{
          if(!Array.isArray(cells)||cells.length!==state.fields.length||
            !cells.every(x=>typeof x==='string')||!cells[0]||!cells[4])throw Error();
          return {cells,keyword:fold(cells[4])};
        });
        fields.splice(0,fields.length,...state.fields);
      }
      return {raw,rows,readError:''};
    }catch{
      return {raw,rows:[],readError:'Không đọc được dữ liệu Salesforce. Kiểm tra quyền lưu trữ của trình duyệt trước khi thử lại.'};
    }
  }
  return {fields,parse,serialize,categories,search,storageKey,read,encode,changeField,changeRecord,changeCategory,fixed:defaults.length};
}

function salesforceField(name,control){
  return h('label',{class:'sf-label'},[h('span',{text:name}),control]);
}

function mountSalesforce(main){
  const {fields,categories,search,storageKey,read,encode,changeRecord,changeCategory}=salesforceModel();
  const manage=mayManage&&(!hostedEdition||adminEnabled());
  const tools=manage?fieldToolbar(
    ()=>fieldDialog(fields.length),()=>fieldDialog(0),()=>fieldDialog(null),()=>editRecord(null)
  ):null;
  let refreshManager;
  const searchIcon='<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>';
  const resetButton=recordAction('Làm mới ô tra cứu','<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>',()=>reset());
  const outputs=fields.slice(0,4).map(()=>h('textarea',{rows:1,readonly:'',placeholder:'—'}));
  const group=h('div',{class:'sf-fields'},outputs.map((input,i)=>salesforceField(fields[i],h('span',{class:'sf-answer'},[input]))));
  const combo=h('input',{id:'sf-kw',role:'combobox',autocomplete:'off','aria-autocomplete':'list','aria-controls':'sf-choices','aria-expanded':'false',placeholder:'Nhập từ khóa để tra cứu…'});
  const clear=recordAction('Xóa từ khóa','<path d="m6 6 12 12M6 18 18 6"/>',()=>{combo.value='';filter();combo.focus()});
  clear.classList.add('sf-clear');
  const choices=h('div',{id:'sf-choices',class:'sf-choices',role:'listbox','aria-label':'Gợi ý '+fields[4],hidden:''});
  const query=h('div',{class:'sf-query'},[toolIcon(searchIcon),combo,clear,choices]);
  const category=h('select',{'aria-label':'Danh mục'});
  const filters=h('div',{class:'sf-filters'},[
    h('div',{class:'sf-label'},[h('label',{for:combo.id,text:fields[4]}),query]),
    resetButton,salesforceField('Danh mục',category)
  ]);
  const count=h('div',{class:'cnt',role:'status'});
  const tbody=h('tbody');
  const header=h('tr');
  const table=h('table',{'aria-label':'Kết quả Salesforce'},[h('thead',{},[header]),tbody]);
  const grid=h('div',{class:'sf-grid'},[table]);
  const blank=h('div',{class:'sf-blank'});
  const view=h('section',{class:'sf-view','aria-labelledby':'sf-title'},[
    h('header',{class:'module-header'},[h('div',{class:'mh workspace-header'},[
      h('h2',{id:'sf-title',text:'Tra Cứu Salesforce'}),
      h('p',{text:'Nhập từ khóa hoặc chọn một dòng để điền 4 trường bên dưới.'})
    ]),tools,h('div',{class:'sf-panel'},[group,filters]),h('div',{class:'results-layout'},[count,layoutPicker('salesforce',grid)])]),
    h('div',{class:'module-body'},[grid,blank])
  ]);
  main.append(view);
  const pinned=view.firstElementChild;
  const measure=typeof ResizeObserver==='function'?new ResizeObserver(()=>{
    pinned.style.setProperty('--sf-height',pinned.offsetHeight+'px');
  }):null;
  measure?.observe(pinned,{box:'border-box'});
  main.classList.add('sf-mode');
  let rows=[],raw,suggestions=[],active=-1,readError='',pendingFrame;
  function load(){
    ({raw,rows,readError}=read());
    if(tools)tools.hidden=!!readError;
    for(const [i,label] of group.querySelectorAll('.sf-label>span:first-child').entries())label.textContent=fields[i];
    filters.querySelector('label').textContent=fields[4];
    choices.setAttribute('aria-label','Gợi ý '+fields[4]);
    table.style.minWidth=(47+(fields.length-5)*10+(manage?7:0))+'rem';
    header.replaceChildren(...fields.map(text=>h('th',{scope:'col',text})));
    if(manage)header.append(h('th',{scope:'col',class:'sf-actions',text:ui('Thao tác')}));
    category.replaceChildren(h('option',{value:'',text:'Tất cả danh mục'}),...categories(rows).map(text=>h('option',{text,value:text})));
    reset(false);
    refreshManager?.();
  }
  function openDialog(title,saveLabel,prepare,success,afterSave){
    if(!manage||readError)return;
    const base=raw;
    const modalView=modal(title,'sf-settings');
    const {node,body,footer}=modalView;
    const warning=h('p',{role:'alert',class:'panel-error'});
    const save=h('button',{type:'button',class:'p',text:saveLabel});
    footer.append(h('button',{type:'button',text:ui('Hủy'),onclick:()=>node.close()}),save);
    save.onclick=async()=>{
      if(save.disabled)return;
      warning.textContent='';
      try{
        if(raw!==base)throw Error('Dữ liệu đã thay đổi. Vui lòng đóng và mở lại.');
        const text=prepare();
        save.disabled=true;
        if(hostedEdition){
          if(!adminEnabled())throw Error('Cần quyền Admin hoặc Owner.');
          const response=await appFetch('/api/admin/salesforce-fields',{method:'POST'});
          if(response.status!==204)throw Error('Không xác nhận được quyền Admin hoặc Owner. Hãy đăng nhập lại.');
        }
        if(!node.open)return;
        if(localStorage.getItem(storageKey)!==base)throw Error('Dữ liệu đã thay đổi. Đóng cửa sổ này và mở lại để xem bản mới nhất.');
        localStorage.setItem(storageKey,text);
        node.close();afterSave?.();load();notice(success);
      }catch(e){
        warning.textContent=e.name==='QuotaExceededError'?'Trình duyệt đã hết chỗ lưu dữ liệu.':e.message||'Chưa lưu được thay đổi.';
        save.disabled=false;
      }
    };
    body.append(warning);
    return modalView;
  }
  function editRecord(row,selected=category.value){
    if(!manage||readError)return;
    const editing=!!row;
    const options=h('datalist',{id:'sf-cases'},categories(rows).map(value=>h('option',{value})));
    const inputs=fields.map((label,i)=>{
      const value=row?.cells[i]??(i===0?selected:'');
      const multiline=i===4||value.includes('\n');
      const input=h(multiline?'textarea':'input',{
        ...(multiline?{rows:i===4?4:2}:{type:'text'}),
        ...(i===0?{list:options.id}:{}),...(i===0||i===4?{required:''}:{})
      });
      input.value=value;
      return input;
    });
    const dialog=openDialog(editing?'Chỉnh sửa bản ghi Salesforce':'Thêm bản ghi Salesforce',
      editing?'Lưu thay đổi':'Lưu bản ghi',()=>{
        for(const i of [0,4])if(!inputs[i].value.trim()){
          inputs[i].focus();throw Error('Vui lòng nhập '+fields[i]+'.');
        }
        return encode(changeRecord(rows,row,inputs.map(input=>input.value)));
      },editing?'Đã cập nhật bản ghi Salesforce.':'Đã thêm bản ghi Salesforce.');
    dialog.body.prepend(h('p',{text:'Các trường có dấu * là bắt buộc. Dữ liệu chỉ lưu trên trình duyệt này.'}),
      h('div',{class:'sf-new'},fields.map((field,i)=>salesforceField(field+(inputs[i].required?' *':''),inputs[i]))),options);
    inputs[0].focus();
  }
  function deleteRecord(row){
    if(!manage||readError)return;
    const dialog=openDialog('Xóa bản ghi Salesforce','Xóa bản ghi',
      ()=>encode(changeRecord(rows,row,null)),'Đã xóa bản ghi Salesforce.');
    dialog.body.prepend(h('strong',{text:'Bạn có chắc muốn xóa bản ghi này?'}),
      h('div',{class:'sf-delete-info'},fields.map((label,i)=>row.cells[i]?
        h('div',{},[h('strong',{text:label}),h('span',{text:row.cells[i]})]):null)),
      h('p',{text:'Thao tác này không thể hoàn tác.'}));
    dialog.footer.lastElementChild.classList.add('sf-danger');
    dialog.footer.firstElementChild.focus();
  }
  function fieldDialog(index){
    if(!manage||readError)return;
    const draft=salesforceModel(),snapshot=draft.read();
    if(snapshot.readError||snapshot.raw!==raw){load();notice('Dữ liệu đã thay đổi. Vui lòng mở lại.');return}
    const adding=index===fields.length,deleting=index===null;
    const label=adding?'Thêm trường':deleting?'Xóa trường':'Chỉnh sửa trường';
    if(deleting&&fields.length===draft.fixed){
      const empty=modal(label+' Salesforce','sf-settings');
      empty.body.append(h('p',{text:'Chưa có trường tùy chỉnh để xóa. 5 trường tra cứu cố định chỉ có thể đổi tên.'}));
      empty.footer.append(h('button',{text:ui('Đóng'),onclick:()=>empty.node.close()}));
      return;
    }
    const select=h('select',{},fields.map((text,value)=>deleting&&value<draft.fixed?null:h('option',{text,value})));
    const input=h('input',{type:'text',maxlength:100,required:''});
    const note=h('p',{class:'mut'});
    const dialog=openDialog(label+' Salesforce',deleting?'Xóa trường':'Lưu thay đổi',()=>{
      const position=adding?fields.length:Number(select.value);
      // Build a fresh change for retries after a failed permissions or storage check.
      const model=salesforceModel(),data=model.read();
      if(data.readError||data.raw!==snapshot.raw)throw Error('Dữ liệu đã thay đổi. Vui lòng mở lại.');
      model.changeField(data.rows,position,deleting?null:input.value);
      return model.encode(data.rows);
    },adding?'Đã thêm trường Salesforce.':deleting?'Đã xóa trường Salesforce.':'Đã cập nhật trường Salesforce.');
    function update(){
      const i=Number(select.value);
      if(deleting){
        const total=snapshot.rows.filter(row=>row.cells[i]).length;
        note.textContent='Xác nhận xóa trường “'+fields[i]+'” và '+total+' giá trị? Các bản ghi vẫn được giữ lại.';
      }else if(!adding){
        input.value=fields[i];
        note.textContent=i<draft.fixed?'Trường tra cứu cố định. Đổi tên sẽ giữ nguyên dữ liệu.':'Đổi tên sẽ giữ nguyên dữ liệu.';
      }else note.textContent='Trường mới sẽ hiển thị trong bảng và biểu mẫu bản ghi.';
    }
    select.onchange=update;update();
    dialog.body.prepend(note);
    if(!deleting)dialog.body.prepend(salesforceField('Tên trường',input));
    else dialog.footer.lastElementChild.classList.add('sf-danger');
    if(!adding)dialog.body.prepend(salesforceField('Chọn trường',select));
    (adding?input:select).focus();
  }
  function manageRecords(){
    if(!manage||readError)return;
    const panel=modal(ui('Quản lý danh mục và bản ghi'),'sf-settings');
    const pick=h('select'),query=h('input',{type:'search',placeholder:'Tìm trong tất cả các trường…'});
    const list=h('div',{class:'sf-column-list'});
    const summary=h('p',{role:'status',class:'mut'});
    let selected=category.value,limit=50;
    const rename=actionButton('Chỉnh sửa danh mục','edit',()=>categoryDialog('edit'),'edit');
    const remove=actionButton('Xóa danh mục','remove',()=>categoryDialog('remove'),'remove');
    const more=moreResults(0,()=>{limit+=50;draw()});
    panel.body.append(h('div',{class:'sf-manager-tools'},[
      salesforceField('Danh mục',pick),salesforceField('Tìm bản ghi',query)
    ]),workspaceActions([
      ['Thêm bản ghi','add',()=>editRecord(null,selected)],
      ['Thêm danh mục','add',()=>categoryDialog('add')]
    ]),summary,list,more);
    panel.body.querySelector('.admin-actions').append(rename,remove);
    panel.footer.append(h('button',{text:ui('Đóng'),onclick:()=>panel.node.close()}));
    function categoryDialog(mode){
      const adding=mode==='add',deleting=mode==='remove',original=adding?null:selected;
      if(!adding&&!original)return;
      const input=h('input',{type:'text',required:'',value:original||''});
      const count=rows.filter(row=>row.cells[0]===original).length;
      const others=categories(rows).filter(name=>name!==original);
      const dest=h('select',{},[h('option',{value:'',text:'Chọn danh mục'}),...others.map(text=>h('option',{value:text,text}))]);
      const title=adding?'Thêm danh mục':deleting?'Xóa danh mục':'Chỉnh sửa danh mục';
      const dialog=openDialog(title,deleting?'Xóa danh mục':'Lưu thay đổi',()=>{
        return changeCategory(rows,original,deleting?null:input.value,dest.value);
      },adding?'Đã thêm danh mục.':deleting?'Đã xóa danh mục.':'Đã cập nhật danh mục.',()=>{
        selected=deleting?dest.value:input.value.trim();query.value='';
      });
      if(deleting){
        dialog.body.prepend(h('p',{text:'Xóa danh mục “'+original+'” ('+count+' bản ghi)?'}));
        if(count&&others.length)dialog.body.append(salesforceField('Chuyển toàn bộ bản ghi sang',dest));
        if(count&&!others.length){
          dialog.body.append(h('p',{text:'Hãy tạo thêm danh mục để chuyển các bản ghi trước khi xóa.'}));
          dialog.footer.lastElementChild.disabled=true;
        }
        dialog.footer.lastElementChild.classList.add('sf-danger');
        dialog.footer.firstElementChild.focus();
      }else{
        dialog.body.prepend(salesforceField('Tên danh mục',input));
        if(count)dialog.body.append(h('p',{text:'Tên mới sẽ được cập nhật cho '+count+' bản ghi.'}));
        input.focus();input.select();
      }
    }
    function draw(){
      rename.disabled=remove.disabled=!selected;
      const needle=norm(query.value).trim();
      const matches=rows.filter(row=>(!selected||row.cells[0]===selected)&&
        (!needle||row.cells.some(cell=>norm(cell).includes(needle))));
      summary.textContent=matches.length+' / '+rows.length+' bản ghi';
      more.hidden=matches.length<=limit;
      if(!more.hidden)more.setAttribute('aria-label',more.title=ui('Hiện thêm (')+(matches.length-limit)+ui(' kết quả nữa)'));
      list.replaceChildren(...matches.slice(0,limit).map(row=>h('div',{class:'sf-column-row'},[
        h('div',{class:'sf-manager-item'},[
          h('strong',{text:row.cells[3]||row.cells[4]}),
          h('small',{text:row.cells.filter((v,i)=>v&&i!==(row.cells[3]?3:4)).join(' · ')})
        ]),
        workspaceActions([['Chỉnh sửa','edit',()=>editRecord(row)],['Xóa','remove',()=>deleteRecord(row)]])
      ])));
    }
    function refresh(){
      if(readError){panel.node.close();return}
      const names=categories(rows);
      if(!names.includes(selected))selected='';
      pick.replaceChildren(h('option',{value:'',text:'Tất cả danh mục'}),...names.map(text=>h('option',{text,value:text})));
      pick.value=selected;draw();
    }
    pick.onchange=()=>{selected=pick.value;limit=50;draw()};
    query.oninput=()=>{limit=50;draw()};
    refreshManager=refresh;
    panel.node.addEventListener('close',()=>{if(refreshManager===refresh)refreshManager=null},{once:true});
    refresh();
  }
  function close(){
    active=-1;
    choices.hidden=true;
    combo.setAttribute('aria-expanded','false');
    combo.removeAttribute('aria-activedescendant');
  }
  function show(){
    if(!suggestions.length)return;
    choices.scrollTop=0;
    choices.replaceChildren(...suggestions.map(({cells},i)=>h('div',{
      id:'sf-opt-'+i,role:'option','aria-selected':'false',onmousedown:e=>e.preventDefault(),onclick:()=>choose(suggestions[i])
    },[h('strong',{text:cells[4]}),h('small',{text:cells.slice(0,4).filter(Boolean).join(' · ')})])));
    choices.hidden=false;
    combo.setAttribute('aria-expanded','true');
  }
  function choose(row){
    combo.value=row.cells[4];
    filter(false,row);
    view.scrollIntoView({block:'start'});
  }
  function reset(focus=true){
    combo.value='';category.value='';
    filter(false,null);
    if(focus)combo.focus({preventScroll:true});
  }
  function renderTable(matches,selected){
    cancelAnimationFrame(pendingFrame);
    tbody.replaceChildren();
    blank.hidden=!!matches.length;
    if(!matches.length){
      blank.replaceChildren(toolIcon(searchIcon),
        h('div',{},[h('strong',{text:rows.length?'Không tìm thấy kết quả':'Chưa có dữ liệu Salesforce'})]),
        h('p',{text:readError||(rows.length?'Thử từ khóa khác hoặc chọn Tất cả danh mục.':
          manage?'Chọn “Thêm bản ghi” để tạo dữ liệu trên trình duyệt này.':'Liên hệ Admin hoặc Owner để thêm bản ghi trên trình duyệt này.')}));
      return;
    }
    let index=0;
    function appendBatch(){
      const fragment=document.createDocumentFragment();
      const end=Math.min(index+100,matches.length);
      while(index<end){
        const row=matches[index++];
        const tr=h('tr',{tabindex:0,onclick:e=>{if(!e.target.closest('.sf-actions'))choose(row)},onkeydown:e=>{
          if(e.target!==e.currentTarget)return;
          if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(row);combo.focus({preventScroll:true})}
        }},row.cells.map(text=>h('td',{text:text||'—'})));
        if(manage){
          const name=row.cells[3]||row.cells[4];
          const edit=iconTool(ui('Chỉnh sửa')+' · '+name,'edit',()=>editRecord(row));
          const remove=iconTool(ui('Xóa')+' · '+name,'remove',()=>deleteRecord(row));
          tr.append(h('td',{class:'sf-actions'},[h('div',{class:'admin-actions'},[edit,remove])]));
        }
        if(row===selected)tr.classList.add('selected');
        fragment.append(tr);
      }
      labelGridRows(header,fragment);
      tbody.append(fragment);
      if(index<matches.length)pendingFrame=requestAnimationFrame(appendBatch);
    }
    appendBatch();
  }
  function filter(open=false,override=undefined){
    close();
    const result=search(rows,combo.value,category.value);
    suggestions=result.suggestions;
    const selected=override===undefined?result.selected:override;
    outputs.forEach((field,i)=>{field.value=selected?.cells[i]||'';field.title=field.value});
    group.classList.toggle('has-value',!!selected);
    clear.hidden=!combo.value;
    count.textContent=result.matches.length+' / '+rows.length+' kết quả';
    renderTable(result.matches,selected);
    if(open)show();
  }
  combo.oninput=()=>filter(true);
  combo.onclick=()=>{if(choices.hidden)show()};
  combo.onblur=close;
  category.onchange=()=>filter();
  combo.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){close();return}
    if(e.key==='Enter'&&!choices.hidden){
      e.preventDefault();choose(suggestions[Math.max(active,0)]);return;
    }
    if(!['ArrowUp','ArrowDown'].includes(e.key)||!suggestions.length)return;
    e.preventDefault();
    if(choices.hidden)show();
    if(active>=0)choices.children[active].setAttribute('aria-selected','false');
    const n=suggestions.length;
    active=e.key==='ArrowDown'?(active+1)%n:active<0?n-1:(active+n-1)%n;
    const option=choices.children[active];
    option.setAttribute('aria-selected','true');combo.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView({block:'nearest'});
  };
  const sync=e=>{if(e.key===storageKey||e.key===null)load()};
  window.addEventListener('storage',sync);
  load();
  return {
    get manageRecords(){return manage&&!readError?manageRecords:null;},
    focus:options=>combo.focus(options),
    dispose(){
      measure?.disconnect();
      window.removeEventListener('storage',sync);
      cancelAnimationFrame(pendingFrame);
      main.classList.remove('sf-mode');view.remove();
    }
  };
}
