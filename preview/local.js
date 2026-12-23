// Local API for the Vercel preview only. Never forward an API request.
const previewRequest=(()=>{
  /*MODEL*/
  /*VALIDATE*/
  const data=JSON.parse(document.getElementById('data').textContent);
  const prefix='call-center-preview-v1.';
  const read=(key,fallback)=>JSON.parse(localStorage.getItem(prefix+key)??'null')??fallback;
  const save=(key,value)=>localStorage.setItem(prefix+key,JSON.stringify(value));
  const error=(message,status=400)=>Response.json({error:message},{status});
  const email='agent@example.invalid';
  const settings={...ticketDefaults(),agents:['Agent A','Agent B'],emails:[email]};
  const now=Date.now();
  for(const item of data.items.filter(row=>row.tab==='outbound')){
    const key='vitadairy.awo.'+item.id+'.v1';
    if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify({leads:['A','B'].map((code,i)=>({
      id:'demo-'+code,number:String(i+1),phone:'000000000'+(i+1),name:'Khách mẫu '+code,
      product:'Sản phẩm '+code,date:new Date().toLocaleDateString('vi-VN'),
      province:i?'Hà Nội':'Đà Nẵng',batch:'Demo',agent:'Agent '+code
    }))}));
  }
  if(!read('tickets',null))save('tickets',[{
    kind:'ticket',id:1,serial:1,version:1,mine:true,subject:'Hỗ trợ kiểm tra mã QR',body:'Khách mẫu cần hỗ trợ nhập mã QR.',
    department:'hotline',creatorEmail:email,to:'',cc:'',bcc:'',name:'Agent A',team:0,priority:1,
    responseHours:8,status:0,flag:false,files:[],time:now,created:now
  }]);
  function tickets(id,method,form){
    const rows=read('tickets',[]);
    if(method==='GET')return Response.json({items:rows.map(r=>ticketView(r)),settings},{headers:{'X-Ticket-Email':email}});
    if(method!=='POST'||!(form instanceof FormData))return error('Yêu cầu không hợp lệ');
    const old=rows.find(r=>r.id===id);
    if(id&&(!old||old.version!==Number(form.get('version'))))return error('Hãy tải lại danh sách.',409);
    const kind=old?.kind??(form.get('kind')==='template'?'template':'ticket');
    const rest=rows.filter(r=>r!==old);
    if(old&&kind==='template'&&form.get('remove')==='1'){
      save('tickets',rest);return Response.json({removed:id});
    }
    const {v,uploads}=ticketChange(form,old||{},kind,settings);
    if(uploads.length)return error('Bản thử không lưu tệp đính kèm. Vui lòng bỏ chọn tệp.');
    const time=Date.now();
    const next={...v,kind,id:id||Math.max(0,...rows.map(r=>r.id))+1,version:(old?.version||0)+1,
      mine:true,created:old?.created||time,time};
    if(kind==='ticket'&&(!old||old.department!==v.department)){
      const counters=read('counters',{hotline:1});
      next.serial=(counters[v.department]||0)+1;
      counters[v.department]=next.serial;save('counters',counters);
    }
    save('tickets',[next,...rest]);return Response.json(ticketView(next));
  }
  return async function previewRequest(url,options={}){
    const {pathname:path}=new URL(url,location.origin);
    const {method='GET',body}=options;
    try{
      const ticket=path.match(/^\/api\/tickets(?:\/(\d+))?$/);
      if(ticket)return tickets(Number(ticket[1]||0),method,body);
      if(path==='/api/shrinkage'){
        const registrations=read('leave',[]);
        if(method==='GET')return Response.json({registrations});
        if(method==='POST'){
          const registration={...JSON.parse(body),status:'pending',version:1};
          save('leave',[registration,...registrations]);return Response.json({registration});
        }
      }
      if(method!=='GET'&&method!=='HEAD')return error('Thao tác này chưa hỗ trợ trong bản thử.',403);
      const revision='0';
      const state={
        '/api/data':{data,revision,hasBackup:false},
        '/api/overview-fields':{fields:[],revision},
        '/api/appearance-effects':{effects:{christmas:{snowfall:false,flakes:false,tet:false,valentine:false,glitter:false}},revision},
        '/api/schedule':{shifts:[],revision},
        '/api/project-schedule':{shifts:[],revision},
        '/api/quality-reports/call-center':{weeks:[],revision},
        '/api/quality-reports/outbound':{weeks:[],revision}
      };
      if(!Object.hasOwn(state,path))return error('Chức năng này chưa có trong bản thử.',404);
      if(new Headers(options.headers).get('If-None-Match')==='"0"')return new Response(null,{status:304});
      return Response.json(state[path],{headers:{ETag:'"0"'}});
    }catch(e){return error(e.message)}
  };
})();
