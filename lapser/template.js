const defaults=[
  ['number','No.'],['phone','Phone'],['name','Customer Name'],['product','Last Product'],
  ['date','Date'],['province','Province'],['batch','Batch'],['agent','Agent']
].map(([key,label])=>({key,label}));
const initialQuestions=id===lapserId||slug(project.title)==='lapser'?[
  {key:'usage',label:'Anh/chị còn sử dụng sản phẩm đã mua lần trước không?',choices:['Có','Không','Chưa sử dụng']},
  {key:'reason',label:'Lý do chính khiến anh/chị chưa mua lại sản phẩm là gì?',choices:['Còn sản phẩm','Giá bán','Khó tìm nơi mua','Đổi sản phẩm','Không còn nhu cầu','Khác']},
  {key:'feedback',label:'Anh/chị có góp ý gì về sản phẩm hoặc dịch vụ?',choices:[]},
  {key:'callback',label:'Anh/chị có muốn được liên hệ lại để tư vấn không?',choices:['Có','Không']}
]:[
  {key:'experience',label:'Anh/chị đánh giá trải nghiệm sử dụng sản phẩm như thế nào?',choices:['Hài lòng','Bình thường','Chưa hài lòng','Chưa sử dụng']},
  {key:'feedback',label:'Anh/chị muốn chia sẻ thêm điều gì về sản phẩm hoặc dịch vụ?',choices:[]}
];
function activeSet(){
  return state.questionSets.find(set=>set.id===state.activeSetId)||state.questionSets[0];
}
function csvFile(filename,rows){
  function cell(value){
    let v=String(value??'');
    if(/^\s*[=+@-]/.test(v)||/^[\t\r\n]/.test(v))v="'"+v;
    return '"'+v.replaceAll('"','""')+'"';
  }
  downloadFile(filename,'\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
}
const fieldName=s=>norm(s).trim().replace(/\s+/g,' ');
function headerKey(label,fields){
  const key=fieldName(label);
  return [...fields,...defaults].find(f=>fieldName(f.label)===key||fieldName(f.key)===key)?.key ||
    new Map([['sdt','phone'],['so dien thoai','phone'],['ho ten','name'],['ten khach hang','name'],['stt','number']]).get(key);
}
function configure(kind,create=false){
  const fields=kind==='fields',title=fields?'Quản lý trường':create?'Tạo bộ câu hỏi':'Chỉnh sửa bộ câu hỏi';
  const m=screen(title),error=errorNode(),list=h('div');
  const draft=create?{id:crypto.randomUUID(),name:'',questions:[]}:structuredClone(activeSet());
  const setName=input('Nhập tên bộ câu hỏi',draft.name);
  const items=fields?structuredClone(state.fields):draft.questions;
  if(!fields)m.body.append(labeled('Tên bộ câu hỏi',setName));
  function modify(index){
    const original=items[index],name=input(fields?'Tên trường':'Nhập câu hỏi',original?.label||'');
    const form=screen((original?'Sửa ':'Thêm ')+(fields?'trường':'câu hỏi')),problem=errorNode();
    const type=select([['text','Open text · Nhập tự do'],['select','Droplist · Chọn một đáp án']]);
    const choices=h('textarea',{rows:4,placeholder:'Mỗi dòng một lựa chọn'});
    choices.value=(original?.choices||[]).join('\n');
    type.value=choices.value?'select':'text';
    const optionsBox=h('div',{},[labeled('Danh sách đáp án',choices),text('small','Mỗi dòng một đáp án.','mut')]);
    type.onchange=()=>optionsBox.hidden=type.value==='text';
    type.onchange();
    form.body.append(labeled(fields?'Tên trường':'Nội dung câu hỏi',name));
    if(!fields)form.body.append(labeled('Kiểu trả lời',type),optionsBox);
    form.body.append(problem);
    form.footer.append(closeButton(form),button('Áp dụng',()=>{
      const label=name.value.trim(),key=original?.key||'custom_'+crypto.randomUUID();
      if(!label||items.some((f,i)=>i!==index&&fieldName(f.label)===fieldName(label))){
        problem.textContent='Vui lòng nhập nội dung không trùng.';return;
      }
      if(fields){
        const reserved=headerKey(label,defaults);
        if(reserved&&reserved!==key){problem.textContent='Tên này thuộc một trường mặc định. Hãy khôi phục trường gốc.';return}
      }
      const choicesList=type.value==='text'?[]:[...new Set(choices.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
      if(!fields&&type.value==='select'&&!choicesList.length){problem.textContent='Thêm ít nhất một lựa chọn.';return}
      items[index]=fields?{key,label}:{key,label,choices:choicesList};
      form.close();drawList();
    },true));
    name.focus();
  }
  function move(i,d){
    const j=i+d;
    [items[i],items[j]]=[items[j],items[i]];drawList();
  }
  function drawList(){
    const rows=items.map((item,i)=>{
      const up=button('↑',()=>move(i,-1)),down=button('↓',()=>move(i,1));
      up.disabled=!i;down.disabled=i===items.length-1;
      up.setAttribute('aria-label','Đưa lên '+item.label);down.setAttribute('aria-label','Đưa xuống '+item.label);
      const remove=actionButton('Xóa','remove',()=>{items.splice(i,1);drawList()});
      if(fields&&item.key==='phone'){remove.disabled=true;remove.title='Phone dùng để dò trùng khách hàng.'}
      return [i+1,item.label,fields?(defaults.find(d=>d.key===item.key)?.label||'Tùy chỉnh'):
        item.choices.length?'Droplist · '+item.choices.join(' / '):'Open text',
        tools(up,down,actionButton('Sửa','edit',()=>modify(i)),remove)];
    });
    list.replaceChildren(table(['STT',fields?'Tên trường':'Câu hỏi',fields?'Trường gốc':'Cách trả lời','Thao tác'],rows));
    const removed=(fields?defaults:draft.id==='default'?initialQuestions:[]).filter(f=>!items.some(i=>i.key===f.key));
    if(!fields&&!items.length)list.replaceChildren(text('p','Chọn Thêm câu hỏi để bắt đầu.','mut'));
    if(removed.length){
      const pick=select(removed.map(f=>[f.key,f.label]));
      list.append(labeled('Khôi phục mục mặc định',pick),button('Khôi phục',()=>{
        items.push(structuredClone(removed.find(f=>f.key===pick.value)));drawList()
      }));
    }
  }
  m.body.append(text('p',fields?'Phone dùng để dò trùng theo Batch. Xóa trường khỏi mẫu vẫn giữ dữ liệu cũ.':
    'Chọn Droplist cho danh sách đáp án hoặc Open text để Agent nhập tự do.','mut'),list,error);
  m.footer.append(actionButton(fields?'Thêm trường':'Thêm câu hỏi','add',()=>modify(items.length)),
    closeButton(m),button(fields?'Lưu thay đổi':'Lưu bộ câu hỏi',()=>{
      if(new Set(items.map(f=>fieldName(f.label))).size!==items.length){error.textContent='Tên đang bị trùng.';return}
      if(fields)state.fields=items;
      else{
        draft.name=setName.value.trim();
        if(!draft.name||state.questionSets.some(s=>s.id!==draft.id&&fieldName(s.name)===fieldName(draft.name))){
          error.textContent='Nhập tên bộ câu hỏi chưa được sử dụng.';setName.focus();return;
        }
        if(!items.length){error.textContent='Vui lòng thêm ít nhất một câu hỏi.';return}
        const idx=state.questionSets.findIndex(s=>s.id===draft.id);
        if(idx<0)state.questionSets.push(draft);else state.questionSets[idx]=draft;
        state.activeSetId=draft.id;
      }
      if(!api.saveState()){error.textContent='Chưa thể lưu thay đổi trên trình duyệt.';return}
      m.close();redraw();showToast('Đã lưu '+items.length+(fields?' trường.':' câu hỏi.'));
    },true));
  drawList();
}
function template(){csvFile(filename+'-Template.csv',[state.fields.map(f=>f.label)])}
function importDialog(){
  const m=screen('Import CSV / Dán Data');
  const file=h('input',{type:'file',accept:'.csv,.tsv,.txt,text/csv'});
  const fields=state.fields, count=fields.length;
  const raw=h('textarea',{rows:5,placeholder:'Dán từ Excel hoặc CSV theo thứ tự mẫu'});
  const header=h('input',{type:'checkbox'}), preview=h('div'),error=errorNode();
  let rows=[],mapping=[];
  function inspect(guess){
    preview.replaceChildren();error.textContent='';mapping=[];
    rows=api.parseRows(raw.value,count);
    const first=rows[0]||[];
    if(!first.length)return;
    if(first.length!==count){error.textContent='Cần '+count+' cột theo mẫu hiện tại. Đã đọc '+first.length+' cột.';return}
    const hints=first.map(x=>headerKey(x,fields));
    if(guess)header.checked=hints.includes('phone');
    const names=first.map((v,i)=>[i,(i+1)+' · '+(v.slice(0,40)||'—')]);
    const positions=fields.map(f=>header.checked?hints.indexOf(f.key):-1);
    const used=new Set(positions.filter(i=>i>=0));
    mapping=positions.map((pos,i)=>{
      const pick=select(names);
      const idx=pos>=0?pos:!used.has(i)?i:first.findIndex((_,j)=>!used.has(j));
      used.add(idx);pick.value=String(idx);return pick;
    });
    preview.append(h('div',{class:'check-grid'},mapping.map((s,i)=>labeled(fields[i].label,s))));
  }
  raw.oninput=()=>inspect(true);
  header.onchange=()=>inspect(false);
  file.onchange=async()=>{
    const chosen=file.files[0];if(!chosen)return;
    try{raw.value=await chosen.text();inspect(true)}
    catch{error.textContent='Không đọc được tệp. Hãy thử dán dữ liệu.'}
  };
  m.body.append(tools(actionButton('Tải mẫu CSV','export',template)),text('p',fields.map(f=>f.label).join(' / '),'mut'),
    labeled('Tệp '+count+' cột',file),labeled('Dữ liệu',raw),
    h('label',{class:'inline-check'},[header,text('span','Dòng đầu là tên cột')]),preview,error);
  m.footer.append(closeButton(m),button('Nhập dữ liệu',()=>{
    if(!mapping.length){error.textContent='Chọn tệp hoặc dán dữ liệu theo mẫu.';return}
    const order=mapping.map(s=>Number(s.value));
    if(new Set(order).size!==count){error.textContent='Mỗi trường phải tương ứng một cột riêng.';return}
    const records=rows.slice(header.checked?1:0).map(row=>row.length===count?
      Object.fromEntries(fields.map(({key},i)=>[key,row[order[i]]])):null);
    const result=api.processImportRawData(records);
    if(result.added||result.duplicates)m.close();
    else error.textContent='Kiểm tra cột Phone và số cột của từng dòng.';
  },true));
}
