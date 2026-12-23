// Standalone browser data. No Salesforce entries belong in the shared Hotline dataset.
function salesforceModel(){
  const fields=['Case Reason','Sub Reason','Sub Reason Detail','Subject','Định nghĩa (KW)','Phạm vi'];
  const fold=value=>norm(value).trim().replace(/\s+/g,' ');
  const key=value=>fold(value).replace(/[^a-z0-9]/g,'');
  const aliases=fields.map(label=>[key(label)]);
  aliases[4].push('kw','dinhnghia','keyword','definition','definitionkw','keywords');
  aliases[5].push('scope');
  function parse(text){
    let items;
    try{items=JSON.parse(text.trim())}catch{throw Error('JSON không hợp lệ. Kiểm tra dấu ngoặc và dấu phẩy.')}
    if(!Array.isArray(items))throw Error('Dữ liệu phải là một mảng JSON gồm các dòng tra cứu.');
    return items.map((item,i)=>{
      const fail=msg=>{throw Error('Dòng '+(i+1)+' – '+msg)};
      if(!item||typeof item!=='object'||Array.isArray(item))fail('Cần một đối tượng JSON.');
      const values=new Map(Object.entries(item).map(([k,v])=>[key(k),v]));
      const cells=aliases.map((names,j)=>{
        const value=values.get(names.find(k=>values.has(k)))??'';
        if(!['string','number'].includes(typeof value))fail(fields[j]+' phải là chữ hoặc số.');
        return String(value).trim();
      });
      if(!cells[0]||!cells[4])fail('Cần Case Reason và Định nghĩa (KW).');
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
  return {fields,parse,serialize,categories,search};
}

function mountSalesforce(main){
  const {fields,parse,categories,search,serialize}=salesforceModel();
  const storageKey='vitadairy.salesforce.v1';
  const searchIcon='<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>';
  const label=(name,control)=>h('label',{class:'sf-label'},[h('span',{text:name}),control]);
  const button=(text,onclick)=>h('button',{type:'button',text,onclick});
  const resetButton=button('Làm mới ô tra cứu',()=>reset());
  resetButton.prepend(toolIcon('<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>'));
  const settings=recordAction('Cài đặt Salesforce',gearIcon,configure);
  settings.classList.add('sf-config');
  const outputs=fields.slice(0,4).map(()=>h('textarea',{rows:1,readonly:'',placeholder:'—'}));
  const group=h('div',{class:'sf-fields'},outputs.map((input,i)=>label(fields[i],h('span',{class:'sf-answer'},[input]))));
  const combo=h('input',{id:'sf-kw',role:'combobox',autocomplete:'off','aria-autocomplete':'list','aria-controls':'sf-choices','aria-expanded':'false',placeholder:'Nhập từ khóa để tra cứu…'});
  const clear=recordAction('Xóa từ khóa','<path d="m6 6 12 12M6 18 18 6"/>',()=>{combo.value='';filter();combo.focus()});
  clear.classList.add('sf-clear');
  const choices=h('div',{id:'sf-choices',class:'sf-choices',role:'listbox','aria-label':'Gợi ý định nghĩa',hidden:''});
  const query=h('div',{class:'sf-query'},[toolIcon(searchIcon),combo,clear,choices]);
  const category=h('select',{'aria-label':'Danh mục'});
  const filters=h('div',{class:'sf-filters'},[
    h('div',{class:'sf-label'},[h('label',{for:combo.id,text:fields[4]}),query]),label('Danh mục',category)
  ]);
  const count=h('div',{class:'cnt',role:'status'});
  const tbody=h('tbody');
  const grid=h('div',{class:'sf-grid'},[h('table',{'aria-label':'Kết quả Salesforce'},[
    h('thead',{},[h('tr',{},fields.map(text=>h('th',{scope:'col',text})))]),tbody
  ])]);
  const blank=h('div',{class:'sf-blank'});
  const view=h('section',{class:'sf-view','aria-labelledby':'sf-title'},[
    h('header',{class:'module-header'},[h('div',{class:'mh workspace-header'},[
      h('div',{},[h('h2',{id:'sf-title',text:'Tra Cứu Salesforce'}),h('p',{text:'Nhập từ khóa hoặc chọn một dòng để điền 4 trường bên dưới.'})]),
      h('div',{class:'row'},[resetButton,settings])
    ])]),
    h('div',{class:'module-body'},[h('div',{class:'sf-panel'},[group,filters]),count,grid,blank])
  ]);
  main.append(view);
  main.classList.add('sf-mode');
  let rows=[],suggestions=[],active=-1,raw=null,readError='',pendingFrame;
  function load(){
    readError='';
    try{raw=localStorage.getItem(storageKey);rows=parse(raw??'[]')}
    catch(error){rows=[];readError='Không đọc được dữ liệu cục bộ. Kiểm tra quyền lưu trữ hoặc nạp lại JSON trong Cài đặt.'}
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
    },[h('strong',{text:cells[4]}),h('small',{text:[cells[0],cells[1],cells[2],cells[3],cells[5]].filter(Boolean).join(' · ')})])));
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
      blank.replaceChildren(toolIcon(rows.length?searchIcon:gearIcon),
        h('div',{},[h('strong',{text:rows.length?'Không tìm thấy kết quả':'Chưa có dữ liệu Salesforce'})]),
        h('p',{text:readError||(rows.length?'Thử từ khóa khác hoặc chọn Tất cả danh mục.':'Mở Cài đặt Salesforce ở góc trên bên phải để nạp tệp JSON hoặc nhập dữ liệu. Dữ liệu chỉ lưu trên trình duyệt này.')}));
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
  function configure(){
    const m=modal('Cài đặt Salesforce','sf-settings');
    const base=raw;
    const editor=h('textarea',{class:'sf-json',rows:8,spellcheck:'false','aria-label':'Dữ liệu JSON'});
    const file=h('input',{type:'file',accept:'.json,application/json','aria-label':'Nạp tệp JSON'});
    const info=h('p',{role:'status'}),error=h('div',{role:'alert'});
    const select=h('select',{'aria-label':'Chọn Case Reason'});
    const rename=h('input',{placeholder:'Tên danh mục mới','aria-label':'Tên danh mục mới'});
    const list=h('datalist',{id:'sf-cases'});
    const inputs=fields.map((name,i)=>h('input',i===0?{list:list.id}:{}));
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
      if(!cells[0]||!cells[4]){error.textContent='Nhập Case Reason và Định nghĩa (KW) để thêm dòng.';return}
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
    function saveDraft(){
      const draft=check();if(!draft)return;
      const text=serialize(draft);
      try{
        if(localStorage.getItem(storageKey)!==base){
          error.textContent='Dữ liệu đã thay đổi ở cửa sổ khác. Xuất bản nháp rồi mở lại Cài đặt.';return;
        }
        if(base!==null&&text!==base&&!confirm('Thay dữ liệu đã lưu trên trình duyệt này bằng '+draft.length+' dòng trong bản nháp?'))return;
        localStorage.setItem(storageKey,text);
      }catch{error.textContent='Không lưu được. Kiểm tra dung lượng và quyền lưu trữ của trình duyệt.';return}
      load();m.node.close();notice('Đã lưu '+draft.length+' dòng Salesforce trên trình duyệt này.');
    }
    file.onchange=async()=>{
      const selected=file.files[0];if(!selected)return;
      file.value='';
      try{
        const text=await selected.text();
        const imported=parse(text);
        if(editor.value!==serialize(rows)&&!confirm('Thay bản nháp hiện tại bằng dữ liệu từ tệp?'))return;
        update(imported);
      }catch(e){error.textContent='Không nạp được tệp. '+e.message}
    };
    editor.oninput=check;
    m.body.append(
      h('p',{text:'Chọn tệp hoặc dán một mảng JSON. Mỗi dòng là một đối tượng có các trường '+fields.join(', ')+'.'}),
      h('div',{class:'row'},[file,button('Xuất JSON',()=>{
        const draft=check();if(draft)downloadFile('salesforce.json',serialize(draft),'application/json');
      })]),
      h('details',{},[h('summary',{text:'Nhập từng dòng'}),h('div',{class:'sf-new'},fields.map((field,i)=>label(field+([0,4].includes(i)?' *':''),inputs[i]))),
        list,button('Thêm vào bản nháp',add)]),
      h('details',{},[h('summary',{text:'Quản lý danh mục'}),h('p',{text:'Nhập Case Reason mới khi thêm dòng để tạo danh mục. Mỗi thay đổi áp dụng cho tất cả dòng thuộc danh mục.'}),
        h('div',{class:'row'},[select,rename,button('Đổi tên',()=>changeCategory(false)),button('Xóa danh mục',()=>changeCategory(true))])]),
      h('div',{class:'row'},[h('strong',{text:'Bản nháp JSON'}),info]),editor,error,
      h('p',{text:'Nạp tệp sẽ thay nội dung bản nháp. Chỉ khi bấm Lưu dữ liệu, bảng trên trình duyệt này mới được thay thế.'})
    );
    m.footer.append(button('Hủy',()=>m.node.close()),save);
    update(rows);
    if(readError)error.textContent=readError;
  }
  const sync=e=>{if(e.key===storageKey||e.key===null)load()};
  window.addEventListener('storage',sync);
  load();
  return {
    focus:options=>combo.focus(options),
    dispose(){
      window.removeEventListener('storage',sync);
      cancelAnimationFrame(pendingFrame);
      main.classList.remove('sf-mode');view.remove();
    }
  };
}
