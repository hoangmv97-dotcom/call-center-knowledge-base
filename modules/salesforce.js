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
  const categories=rows=>[...new Set(rows.map(r=>r.cells[0]))].sort((a,b)=>a.localeCompare(b,'vi'));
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
  function encode(rows){
    if(JSON.stringify(fields)===JSON.stringify(defaults))return serialize(rows);
    return JSON.stringify({version:2,fields,rows:rows.map(row=>row.cells)});
  }
  function read(){
    let raw=null;
    try{
      raw=localStorage.getItem(storageKey);
      let rows;
      if(raw===null||raw.trimStart().startsWith('[')){
        fields.splice(0,fields.length,...defaults);
        rows=parse(raw??'[]');
      }else{
        const state=JSON.parse(raw);
        if(state?.version!==2||!Array.isArray(state.rows))throw Error();
        validateFields(state.fields);
        rows=state.rows.map(cells=>{
          if(!Array.isArray(cells)||cells.length!==state.fields.length||
            !cells.every(x=>typeof x==='string')||!cells[0]||!cells[4])throw Error();
          return {cells,keyword:fold(cells[4])};
        });
        fields.splice(0,fields.length,...state.fields);
      }
      return {raw,rows,readError:''};
    }catch{
      return {raw,rows:[],readError:'Không đọc được dữ liệu cục bộ. Kiểm tra quyền lưu trữ hoặc nạp lại JSON trong Setting → Nhập dữ liệu → Salesforce.'};
    }
  }
  return {fields,parse,serialize,categories,search,storageKey,read,encode,changeField,fixed:defaults.length};
}

function salesforceField(name,control){
  return h('label',{class:'sf-label'},[h('span',{text:name}),control]);
}

function mountSalesforce(main){
  const {fields,categories,search,storageKey,read}=salesforceModel();
  let state=read();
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
  const grid=h('div',{class:'sf-grid'},[h('table',{'aria-label':'Kết quả Salesforce',style:'min-width:'+Math.max(47,fields.length*10)+'rem'},[
    h('thead',{},[h('tr',{},fields.map(text=>h('th',{scope:'col',text})))]),tbody
  ])]);
  const blank=h('div',{class:'sf-blank'});
  const view=h('section',{class:'sf-view','aria-labelledby':'sf-title'},[
    h('header',{class:'module-header'},[h('div',{class:'mh workspace-header'},[
      h('h2',{id:'sf-title',text:'Tra Cứu Salesforce'}),
      h('p',{text:'Nhập từ khóa hoặc chọn một dòng để điền 4 trường bên dưới.'})
    ])]),
    h('div',{class:'module-body'},[h('div',{class:'sf-panel'},[group,filters]),count,grid,blank])
  ]);
  main.append(view);
  main.classList.add('sf-mode');
  let rows=[],suggestions=[],active=-1,readError='',pendingFrame;
  function load(){
    const previous=JSON.stringify(fields);
    const data=state||read();
    state=null;
    ({rows,readError}=data);
    if(previous!==JSON.stringify(fields)){
      for(const [i,label] of group.querySelectorAll('.sf-label>span:first-child').entries())label.textContent=fields[i];
      filters.querySelector('label').textContent=fields[4];
      choices.setAttribute('aria-label','Gợi ý '+fields[4]);
      grid.querySelector('table').style.minWidth=Math.max(47,fields.length*10)+'rem';
      grid.querySelector('thead tr').replaceChildren(...fields.map(text=>h('th',{scope:'col',text})));
    }
    category.replaceChildren(h('option',{value:'',text:'Tất cả danh mục'}),...categories(rows).map(text=>h('option',{text,value:text})));
    reset(false);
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
        h('p',{text:readError||(rows.length?'Thử từ khóa khác hoặc chọn Tất cả danh mục.':'Mở Setting → Nhập dữ liệu → Salesforce trên thanh bên để nạp tệp JSON hoặc nhập dữ liệu. Dữ liệu chỉ lưu trên trình duyệt này.')}));
      return;
    }
    let index=0;
    function appendBatch(){
      const fragment=document.createDocumentFragment();
      const end=Math.min(index+100,matches.length);
      while(index<end){
        const row=matches[index++];
        const tr=h('tr',{tabindex:0,onclick:()=>choose(row),onkeydown:e=>{
          if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(row);combo.focus({preventScroll:true})}
        }},row.cells.map(text=>h('td',{text:text||'—'})));
        if(row===selected)tr.classList.add('selected');
        fragment.append(tr);
      }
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
    reload:load,
    focus:options=>combo.focus(options),
    dispose(){
      window.removeEventListener('storage',sync);
      cancelAnimationFrame(pendingFrame);
      main.classList.remove('sf-mode');view.remove();
    }
  };
}

function openSalesforceSettings(onSaved){
  const {fields,parse,serialize,categories,storageKey,read,encode,changeField,fixed}=salesforceModel();
  const {rows,raw:base,readError}=read();
  const originalFields=JSON.stringify(fields),originalJSON=serialize(rows);
  const manage=mayManage&&(!hostedEdition||adminEnabled());
  const button=(text,onclick)=>h('button',{type:'button',text,onclick});
  const m=modal('Nhập dữ liệu Salesforce','sf-settings');
  const editor=h('textarea',{class:'sf-json',rows:8,spellcheck:'false','aria-label':'Dữ liệu JSON'});
  const file=h('input',{type:'file',accept:'.json,application/json','aria-label':'Nạp tệp JSON'});
  const info=h('p',{role:'status'}),error=h('div',{role:'alert'});
  const select=h('select',{'aria-label':'Chọn Case Reason'});
  const rename=h('input',{placeholder:'Tên danh mục mới','aria-label':'Tên danh mục mới'});
  const list=h('datalist',{id:'sf-cases'});
  const inputs=fields.map((name,i)=>h('input',i===0?{list:list.id}:{}));
  const form=h('div',{class:'sf-new'}),help=h('p'),caseHelp=h('p');
  const fieldPanel=manage?h('details',{class:'sf-columns'}):null;
  function renderFields(){
    help.textContent='Chọn tệp hoặc dán một mảng JSON. Mỗi dòng là một đối tượng có các trường '+fields.join(', ')+'.';
    caseHelp.textContent='Nhập '+fields[0]+' mới khi thêm dòng để tạo danh mục. Mỗi thay đổi áp dụng cho tất cả dòng thuộc danh mục.';
    select.setAttribute('aria-label','Chọn '+fields[0]);
    form.replaceChildren(...fields.map((name,i)=>salesforceField(name+([0,4].includes(i)?' *':''),inputs[i])));
    if(!fieldPanel)return;
    const list=h('div',{class:'sf-column-list'});
    for(const [index,name] of fields.entries()){
      const edit=actionButton('Chỉnh sửa','edit',()=>editField(index),'edit');
      edit.setAttribute('aria-label','Chỉnh sửa trường '+name);
      const remove=index>=fixed?actionButton('Xóa','remove',()=>removeField(index),'remove'):null;
      remove?.setAttribute('aria-label','Xóa trường '+name);
      list.append(h('div',{class:'sf-column-row'},[
        h('span',{text:name}),index<fixed?h('small',{class:'mut',text:'Cố định'}):null,
        h('div',{class:'admin-actions'},[edit,remove])
      ]));
    }
    fieldPanel.replaceChildren(h('summary',{text:'Quản lý trường Salesforce'}),
      h('p',{text:'Có thể đổi tên 5 trường cố định. Trường thêm mới sẽ hiển thị ở cuối bảng và trong mục Nhập từng dòng.'}),
      list,h('div',{class:'admin-actions'},[actionButton('Thêm trường','add',()=>editField(fields.length),'add')]),
      h('p',{text:'Bấm Lưu dữ liệu để lưu các thay đổi trên trình duyệt này.'}));
  }
  function editField(index){
    const draft=check();
    if(!manage||!draft)return;
    const adding=index===fields.length;
    const dialog=modal(adding?'Thêm trường Salesforce':'Chỉnh sửa trường Salesforce');
    const input=h('input',{type:'text',maxlength:100,value:fields[index]||'',required:'','aria-label':'Tên trường'});
    const warning=h('p',{role:'alert',class:'panel-error'});
    const submit=button('Áp dụng',()=>{
      try{changeField(draft,index,input.value)}catch(e){warning.textContent=e.message;input.focus();return}
      if(adding)inputs.push(h('input'));
      dialog.node.close();renderFields();update(draft);
      fieldPanel.querySelectorAll('button.edit')[index]?.focus();
    });
    submit.className='p';
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submit.click()}};
    dialog.body.append(salesforceField('Tên trường',input),warning);
    dialog.footer.append(button('Hủy',()=>dialog.node.close()),submit);
    input.focus();input.select();
  }
  function removeField(index){
    const draft=check();
    if(!manage||!draft||index<fixed)return;
    const count=draft.filter(row=>row.cells[index]).length;
    if(!confirm('Xóa trường “'+fields[index]+'” và '+count+' giá trị khỏi bản nháp? Các dòng khác vẫn được giữ lại.'))return;
    changeField(draft,index,null);inputs.splice(index,1);renderFields();update(draft);
  }
  const save=button('Lưu dữ liệu',saveDraft);
  save.className='p';
  function check(){
    try{
      const draft=parse(editor.value);
      const cats=categories(draft),old=select.value;
      info.textContent=draft.length+' dòng · '+cats.length+' danh mục';
      select.replaceChildren(...cats.map(text=>h('option',{value:text,text})));
      if(cats.includes(old))select.value=old;
      list.replaceChildren(...cats.map(value=>h('option',{value})));
      error.textContent='';save.disabled=false;
      return draft;
    }catch(e){error.textContent=e.message;info.textContent='';save.disabled=true;return null}
  }
  function update(draft){
    editor.value=serialize(draft);
    check();
  }
  function add(){
    const draft=check();if(!draft)return;
    const cells=inputs.map(input=>input.value.trim());
    if(!cells[0]||!cells[4]){error.textContent='Nhập '+fields[0]+' và '+fields[4]+' để thêm dòng.';return}
    draft.push({cells});update(draft);
    inputs.forEach(input=>input.value='');
    editor.scrollTop=editor.scrollHeight;
  }
  function changeCategory(remove){
    const draft=check();if(!draft)return;
    const current=select.value,next=rename.value.trim();
    if(!current){error.textContent='Thêm dòng có Case Reason để tạo danh mục.';return}
    const affected=draft.filter(r=>r.cells[0]===current);
    if(remove){
      if(!confirm('Bỏ danh mục “'+current+'” và '+affected.length+' dòng khỏi bản nháp?'))return;
      update(draft.filter(r=>r.cells[0]!==current));
    }else{
      if(!next){error.textContent='Nhập tên danh mục mới.';return}
      if(next!==current&&categories(draft).includes(next)){error.textContent='Tên danh mục đã tồn tại.';return}
      for(const row of affected)row.cells[0]=next;
      update(draft);select.value=next;
    }
    rename.value='';
  }
  async function saveDraft(){
    const draft=check();if(!draft)return;
    const text=encode(draft);
    const schemaChanged=originalFields!==JSON.stringify(fields);
    if(schemaChanged&&hostedEdition){
      if(!manage||!adminEnabled()){error.textContent='Cần quyền Admin hoặc Owner.';return}
      m.node.inert=true;
      try{
        const response=await appFetch('/api/admin/salesforce-fields',{method:'POST'});
        if(!m.node.open)return;
        if(response.status!==204)throw Error();
      }catch{error.textContent='Không xác nhận được quyền Admin hoặc Owner. Kiểm tra phiên đăng nhập rồi thử lại.';return}
      finally{m.node.inert=false}
    }
    try{
      if(localStorage.getItem(storageKey)!==base){
        error.textContent='Dữ liệu đã thay đổi ở cửa sổ khác. Xuất bản nháp rồi mở lại mục Nhập dữ liệu.';return;
      }
      if(base!==null&&text!==base&&!confirm('Thay dữ liệu đã lưu trên trình duyệt này bằng '+draft.length+' dòng trong bản nháp?'))return;
      localStorage.setItem(storageKey,text);
    }catch{error.textContent='Không lưu được. Kiểm tra dung lượng và quyền lưu trữ của trình duyệt.';return}
    m.node.close();onSaved('Đã lưu '+draft.length+' dòng Salesforce trên trình duyệt này.');
  }
  file.onchange=async()=>{
    const selected=file.files[0];if(!selected)return;
    file.value='';
    try{
      const text=await selected.text();
      const imported=parse(text);
      if(editor.value!==originalJSON&&!confirm('Thay bản nháp hiện tại bằng dữ liệu từ tệp?'))return;
      update(imported);
    }catch(e){error.textContent='Không nạp được tệp. '+e.message}
  };
  editor.oninput=check;
  renderFields();
  m.body.append(
    help,
    h('div',{class:'row'},[file,button('Xuất JSON',()=>{
      const draft=check();if(draft)downloadFile('salesforce.json',serialize(draft),'application/json');
    })]),
    ...(fieldPanel?[fieldPanel]:[]),
    h('details',{},[h('summary',{text:'Nhập từng dòng'}),form,
      list,button('Thêm vào bản nháp',add)]),
    h('details',{},[h('summary',{text:'Quản lý danh mục'}),caseHelp,
      h('div',{class:'row'},[select,rename,button('Đổi tên',()=>changeCategory(false)),button('Xóa danh mục',()=>changeCategory(true))])]),
    h('div',{class:'row'},[h('strong',{text:'Bản nháp JSON'}),info]),editor,error,
    h('p',{text:'Nạp tệp sẽ thay nội dung bản nháp. Chỉ khi bấm Lưu dữ liệu, bảng trên trình duyệt này mới được thay thế.'})
  );
  m.footer.append(button('Hủy',()=>m.node.close()),save);
  if(readError){error.textContent=readError;save.disabled=true}
  else update(rows);
}
