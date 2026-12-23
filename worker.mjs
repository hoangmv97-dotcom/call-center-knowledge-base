// The build embeds the standalone page, its accepted formats and its record IDs.
const limit = 25 * 1024 * 1024;
const base = '/api/attachments';
const noCache = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const sharedRoot='hotline-shared/v1/';
const encoder=new TextEncoder();
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const sameOrigin=request=>request.headers.get('Origin')===new URL(request.url).origin;
// The original administrator retains oversight. The editor has no bootstrap password.
const passwordKey=sharedRoot+'admin-mode/password-v1';
const editorKey=sharedRoot+'admin-mode/editor-v1';
const cookieNames=['__Host-hotline_admin','__Host-hotline_admin_embed'];
const adminLifetime=8*60*60;
const failedAttempts=new Map();
async function adminCredential(env,role){
  const record=await env.BUCKET.get(role==='editor'?editorKey:passwordKey);
  if(role==='editor'&&!record)return null;
  const verifier=record?await record.text():env.HOTLINE_ADMIN_BOOTSTRAP;
  if(!env.HOTLINE_SESSION_SECRET||!/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(verifier))throw new Error('Admin configuration');
  const [salt,hash]=verifier.split('.');
  return {salt,hash,etag:record?.etag};
}
async function passwordHash(password,salt){
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:encoder.encode(salt)},key,256);
  return hex(new Uint8Array(bits));
}
function equalHash(a,b){
  let diff=0;
  for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function adminSignature(env,credential,body){
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.HOTLINE_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=await crypto.subtle.sign('HMAC',key,encoder.encode('hotline-admin-v1:'+credential.salt+':'+body));
  return hex(new Uint8Array(signature));
}
async function sessionRole(request,env){
  const cookies=(request.headers.get('Cookie')||'').split(';').map(part=>part.trim());
  for(const name of cookieNames){
    const token=cookies.find(part=>part.startsWith(name+'='))?.slice(name.length+1);
    if(!/^(leader|editor)\.\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token))continue;
    const [role,expires,nonce,mac]=token.split('.');
    if(Number(expires)<=Date.now())continue;
    const credential=await adminCredential(env,role);
    if(credential&&equalHash(mac,await adminSignature(env,credential,[role,expires,nonce].join('.'))))return role;
  }
  return null;
}
function adminResponse(token=''){
  const headers=new Headers(noCache);
  const attributes='; HttpOnly; Secure; Path=/; Max-Age='+(token?adminLifetime:0);
  headers.append('Set-Cookie',cookieNames[0]+'='+token+attributes+'; SameSite=Lax');
  headers.append('Set-Cookie',cookieNames[1]+'='+token+attributes+'; SameSite=None; Partitioned');
  return Response.json({ok:true},{headers});
}
async function adminRoute(request,env,path){
  if(request.method!=='POST'||!sameOrigin(request))return json({error:'Yêu cầu không hợp lệ.'},403);
  if(path==='logout')return adminResponse();
  if(path==='salesforce-fields'){
    // Authorize the local schema change without collecting the browser's Salesforce data.
    if(request.headers.get('X-Hotline-Admin')!=='1'||!await sessionRole(request,env))
      return json({error:'Cần quyền Admin hoặc Owner.'},403);
    return new Response(null,{status:204,headers:noCache});
  }
  if(!['login','password','editor','disable-editor'].includes(path))return json({},404);
  if(!/^application\/json\b/i.test(request.headers.get('Content-Type')||'')||Number(request.headers.get('Content-Length'))>4096)return json({error:'Dữ liệu không hợp lệ.'},400);
  const client=request.headers.get('CF-Connecting-IP')||request.headers.get('oai-authenticated-user-id')||'anonymous';
  const attempts=failedAttempts.get(client);
  if(attempts?.until>Date.now()&&attempts.count>=5)return json({error:'Sai mật khẩu nhiều lần. Vui lòng thử lại sau một phút.'},429);
  const {password,next,role='leader'}=await request.json().catch(()=>null)||{};
  if(!['editor','leader'].includes(role))return json({error:'Vai trò không hợp lệ.'},400);
  const changing=path!=='login';
  if(changing&&(role!=='leader'||request.headers.get('X-Hotline-Admin')!=='1'||await sessionRole(request,env)!=='leader'))
    return json({error:'Chỉ Owner được quản lý mật khẩu.'},403);
  const credential=await adminCredential(env,role);
  if(!credential)return json({error:'Owner chưa thiết lập mật khẩu Admin.'},403);
  if(typeof password!=='string'||!password||password.length>128)return json({error:'Kiểm tra mật khẩu của vai trò đã chọn.'},400);
  if(!equalHash(await passwordHash(password,credential.salt),credential.hash)){
    if(failedAttempts.size>=4096)failedAttempts.delete(failedAttempts.keys().next().value);
    failedAttempts.set(client,attempts?.until>Date.now()?{...attempts,count:attempts.count+1}:{count:1,until:Date.now()+60000});
    return json({error:'Mật khẩu chưa đúng với vai trò đã chọn.'},403);
  }
  failedAttempts.delete(client);
  if(path==='disable-editor'){
    await env.BUCKET.delete(editorKey);
    return json({ok:true});
  }
  if(changing){
    const editor=await adminCredential(env,'editor');
    if(typeof next!=='string'||next.trim().length<8||next.length>128||next===password)
      return json({error:'Dùng mật khẩu mới khác mật khẩu hiện tại, từ 8 đến 128 ký tự.'},400);
    if(editor&&equalHash(await passwordHash(next,editor.salt),editor.hash))
      return json({error:'Chọn mật khẩu mới khác với mật khẩu Admin hiện tại.'},400);
    const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
    const verifier=salt+'.'+await passwordHash(next,salt);
    const target=path==='editor'?editor:credential;
    const onlyIf=target?.etag?{etagMatches:target.etag}:{etagDoesNotMatch:'*'};
    if(!await env.BUCKET.put(path==='editor'?editorKey:passwordKey,verifier,{onlyIf}))return json({error:'Mật khẩu đã thay đổi. Vui lòng mở lại chế độ Admin.'},409);
    return path==='editor'?json({ok:true}):adminResponse();
  }
  const body=role+'.'+(Date.now()+adminLifetime*1000)+'.'+hex(crypto.getRandomValues(new Uint8Array(16)));
  return adminResponse(body+'.'+await adminSignature(env,credential,body));
}
function json(body,status=200) {
  return Response.json(body,{status,headers:noCache});
}
function metadata(object) {
  const [,item,id] = object.key.split('/');
  return {item,id,name:object.customMetadata.name,type:object.httpMetadata.contentType,size:object.size};
}
async function initialData(bucket,prefix){
  const data=structuredClone(seed);
  if(!prefix)return data;
  const items=new Map(data.items.map(it=>[it.id,it]));
  let cursor;
  do{
    const batch=await bucket.list({prefix,cursor,include:['customMetadata','httpMetadata']});
    for(const obj of batch.objects){
      const {item,...file}=metadata(obj);
      if(items.has(item))(items.get(item).attachments||=[]).push({...file,remoteItem:item});
    }
    cursor=batch.truncated?batch.cursor:undefined;
  }while(cursor);
  return data;
}
function snapshotResponse(object,revision,hasBackup,headers){
  const reader=object.body.getReader();
  const stream=new ReadableStream({
    start(controller){controller.enqueue(encoder.encode('{"data":'));},
    async pull(controller){
      const {done,value}=await reader.read();
      if(!done){controller.enqueue(value);return;}
      const metadata=JSON.stringify({revision,hasBackup});
      controller.enqueue(encoder.encode(','+metadata.slice(1)));
      controller.close();
    },
    cancel(reason){return reader.cancel(reason);}
  });
  return new Response(stream,{headers:{...headers,'Content-Type':'application/json'}});
}
async function storeInlineImages(data,bucket,writtenKeys){
  const stored=[];
  const extensions={jpeg:'jpg',png:'png',gif:'gif',webp:'webp',avif:'avif'};
  for(const item of data.items){
    const match=/^data:image\/(jpeg|png|gif|webp|avif);base64,/i.exec(item.img||'');
    if(!match||item.img.length-match[0].length>Math.ceil(limit/3)*4)continue;
    let binary;
    try{binary=atob(item.img.slice(match[0].length));}catch{continue;}
    if(!binary.length||binary.length>limit)continue;
    const format=match[1].toLowerCase(),id=crypto.randomUUID();
    const key=sharedRoot+'uploads/'+id;
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    await bucket.put(key,bytes,{
      httpMetadata:{contentType:'image/'+format},customMetadata:{name:'image-'+id+'.'+extensions[format]}
    });
    writtenKeys.push(key);
    item.img=base+'/~uploads/'+id;
    stored.push([item.id,item.img]);
  }
  return stored;
}
// Keep each upload below the gateway request limit. Publish only a complete file.
async function receiveUploadPart(request,bucket,key,id,name,type){
  const params=new URL(request.url).searchParams;
  const total=Number(params.get('total')),offset=Number(params.get('offset')),partSize=3*1024*1024;
  if(!Number.isSafeInteger(total)||total<=partSize||total>limit)return json({error:'Dung lượng không hợp lệ.'},400);
  const parts=Array.from({length:Math.ceil(total/partSize)-1},(_,i)=>sharedRoot+'pending/'+id+'/'+i);
  const clear=()=>bucket.delete(parts);
  if(params.get('cancel')==='1'){await clear();return new Response(null,{status:204});}
  if(!params.has('offset')||!Number.isSafeInteger(offset)||offset<0||offset>=total||offset%partSize||
    Number(request.headers.get('Content-Length'))!==Math.min(partSize,total-offset)||!request.body)
    return json({error:'Phần tệp không hợp lệ.'},400);
  if(offset+partSize<total){
    await bucket.put(parts[offset/partSize],request.body,{customMetadata:{total:String(total)}});
    return json({received:offset+partSize},202);
  }
  try{
    const data=new Uint8Array(total);
    for(const [index,path] of parts.entries()){
      const part=await bucket.get(path);
      if(part?.size!==partSize||part.customMetadata?.total!==String(total))return json({error:'Tệp tải lên chưa đủ. Hãy chọn lại tệp.'},409);
      data.set(new Uint8Array(await part.arrayBuffer()),index*partSize);
    }
    const tail=new Uint8Array(await request.arrayBuffer());
    if(tail.length!==total-offset)return json({error:'Tệp tải lên chưa đủ.'},400);
    data.set(tail,offset);
    const stored=await bucket.put(key,data,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:type},customMetadata:{name}});
    return stored?json({id,name,size:total,type,remoteItem:'~uploads'},201):json({error:'ID tệp đã tồn tại.'},409);
  }finally{await clear().catch(()=>{});}
}
const sharedDocuments=sharedRoot+'documents/';
const leaderOnly=()=>json({error:'Thao tác này chỉ dành cho Owner.'},403);
function retainsRecords(before,after){
  const ids=new Set(after.map(row=>row.id));
  return before.every(row=>ids.has(row.id));
}
async function documentRoute(request,bucket,root,prefix,backup,leader){
  const headKey=root+'head';
  const head=await bucket.get(headKey);
  const pointers=head?await head.json():null;
  const revision=pointers?.current||'0';
  if(request.method==='GET'||(request.method==='HEAD'&&!backup)){
    const tag='"'+revision+'"';
    if(!backup&&request.headers.get('If-None-Match')===tag)
      return new Response(null,{status:304,headers:{...noCache,ETag:tag}});
    if(request.method==='HEAD')return new Response(null,{headers:{...noCache,ETag:tag}});
    const version=backup?pointers?.previous:pointers?.current;
    if(backup&&!version)return json({error:'Chưa có bản sao tự động.'},404);
    const headers=backup?noCache:{...noCache,ETag:tag};
    const hasBackup=!!pointers?.previous;
    if(version){
      // Saved snapshots are already validated. Stream them without buffering embedded files.
      const snapshot=await bucket.get(root+version);
      if(!snapshot)return json({error:'Chưa đọc được phiên bản đã lưu.'},503);

      return snapshotResponse(snapshot,revision,hasBackup,headers);
    }
    const data=validateDataset(await initialData(bucket,prefix));
    return Response.json({data,revision,hasBackup},{headers});
  }
  if(backup||request.method!=='PUT')return json({error:'Phương thức không hợp lệ.'},405);
  if(!sameOrigin(request))return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
  const conflict=()=>json({error:'Một cửa sổ khác đã lưu dữ liệu. Tải lại trang trước khi chỉnh sửa tiếp.'},409);
  if(request.headers.get('If-Match')!==revision)return conflict();
  const single=new URL(request.url).searchParams.get('record')==='1';
  const prior=(single||!leader)?validateDataset(pointers?await (await bucket.get(root+revision)).json():await initialData(bucket,prefix)):null;
  let data;
  try{
    const input=await request.json();
    if(single){
      const {originalId,record,fields}=input;
      const index=originalId===null?-1:prior.items.findIndex(it=>it.id===originalId);
      if(originalId!==null&&index<0)return conflict();
      const items=prior.items.slice();
      if(index<0)items.unshift(record);
      else if(items[index].tab===record.tab)items[index]=record;
      else{items.splice(index,1);items.push(record);}
      data=validateDataset({...prior,items,...(fields===undefined?{}:{fields})});
    }else data=validateDataset(input);
  }catch(error){return json({error:error.message},400);}
  if(!leader&&!single){
    // Admin can maintain knowledge-base content, but site settings stay Owner-only.
    const settings=({items,fields,tabs,parentOrder,...rest})=>JSON.stringify(rest);
    if(settings(prior)!==settings(data))return leaderOnly();
  }
  let previous=revision;
  if(!pointers){
    previous=crypto.randomUUID();
    await bucket.put(root+previous,JSON.stringify(await initialData(bucket,prefix)));
  }
  const current=crypto.randomUUID();
  const writtenKeys=[];
  let keepObjects=false;
  try{
    const storedImages=await storeInlineImages(data,bucket,writtenKeys);
    await bucket.put(root+current,JSON.stringify(data));
    writtenKeys.push(root+current);
    keepObjects=true;
    const published=await bucket.put(headKey,JSON.stringify({current,previous}),{
      onlyIf:head?{etagMatches:head.etag}:{etagDoesNotMatch:'*'}
    });
    if(!published){keepObjects=false;return conflict();}
    return json({revision:current,hasBackup:true,storedImages});
  }finally{
    if(!keepObjects)for(const key of writtenKeys)await bucket.delete(key).catch(()=>{});
  }
}
function scheduleTeam(value){
  const label=String(value??'').normalize('NFKC').trim().toLowerCase().replace(/[-_]+/g,' ').replace(/\s+/g,' ');
  if(['outbound','outbound team','team outbound','agent outbound'].includes(label))return 'outbound';
  if(['call center','call center team','team call center','agent call center','hotline','team hotline','call center/hotline','call center / hotline'].includes(label))return 'call-center';
  return '';
}
const leaveRegistrationTeam=entry=>entry.teamId||scheduleTeam(entry.team);
const formFieldId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const overviewFieldsKey=sharedRoot+'overview-fields.json';
const formImageLimit=3*1024*1024;
const formImageTypes=new Map([
  ['image/png',bytes=>[137,80,78,71,13,10,26,10].every((byte,index)=>bytes[index]===byte)],
  ['image/jpeg',bytes=>bytes[0]===255&&bytes[1]===216&&bytes[2]===255],
  ['image/gif',bytes=>/^GIF8[79]a$/.test(String.fromCharCode(...bytes.slice(0,6)))],
  ['image/webp',bytes=>String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP']
]);
const validOverviewModule=id=>Object.hasOwn(formLabelsByModule,id)||['outbound','hotline','quality','report','tickets'].includes(id)||
  id.startsWith('custom-')&&formFieldId.test(id.slice(7));
async function formImageVisible(bucket,moduleId,id){
  const module=await configuredOverviewModule(bucket,moduleId);
  if(!module||module.hidden)return false;
  const hasImage=fields=>fields?.some(field=>field.type==='image'&&field.value===id);
  if(hasImage(module.fields)||hasImage(module.formFields)||module.children?.some(child=>hasImage(child.fields)))return true;
  const formIds=(module.formFields||[]).filter(field=>field.type==='image').map(field=>field.id);
  const storage={shrinkage:'shrinkage-registrations.json',project:'project-schedule.json',schedule:'work-schedule.json'};
  if(moduleId==='quality'&&formIds.length){
    for(const source of ['outbound','call-center']){
      const reports=await bucket.get(sharedRoot+'quality-reports/'+source+'.json');
      if(reports&&(await reports.json()).some(row=>formIds.some(key=>row.formValues?.[key]===id)))return true;
    }
  }
  if(!formIds.length||!Object.hasOwn(storage,moduleId))return false;
  const document=await bucket.get(sharedRoot+storage[moduleId]);
  const rows=document?await document.json():[];
  return rows.some(row=>formIds.some(key=>row.formValues?.[key]===id));
}
async function formImageRoute(request,bucket,moduleId,id,admin){
  if(!validOverviewModule(moduleId)||!formFieldId.test(id))return new Response(null,{status:404});
  const key=sharedRoot+'form-images/'+moduleId+'/'+id;
  if(request.method==='PUT'){
    if(!admin){
      const module=moduleId==='shrinkage'&&await configuredOverviewModule(bucket,moduleId);
      if(!module||module.hidden||!module.formFields?.some(field=>field.type==='image'))
        return json({error:'Biểu mẫu chưa cho phép tải ảnh.'},403);
    }
    if(!sameOrigin(request))return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
    const type=request.headers.get('Content-Type');
    const size=Number(request.headers.get('Content-Length'));
    const sniff=formImageTypes.get(type);
    if(!sniff||!Number.isInteger(size)||size<8||size>formImageLimit)return json({error:'Chọn ảnh PNG, JPG, WEBP hoặc GIF tối đa 3 MB.'},400);
    const bytes=new Uint8Array(await request.arrayBuffer());
    if(bytes.length!==size||!sniff(bytes))return json({error:'Tệp ảnh không hợp lệ.'},400);
    const stored=await bucket.put(key,bytes,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:type},customMetadata:{team:''}});
    return stored?json({id},201):json({error:'Mã ảnh đã được sử dụng.'},409);
  }
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
  if(!admin&&!await formImageVisible(bucket,moduleId,id))return new Response(null,{status:404});
  const file=request.method==='HEAD'?await bucket.head(key):await bucket.get(key);
  if(!file||!formImageTypes.has(file.httpMetadata?.contentType))return new Response(null,{status:404});
  return new Response(request.method==='HEAD'?null:file.body,{headers:{...noCache,'Content-Type':file.httpMetadata.contentType}});
}
async function configuredOverviewModule(bucket,moduleId){
  const config=await bucket.get(overviewFieldsKey);
  return config&&(await config.json()).find(item=>item.id===moduleId);
}
function configuredFormFields(module){
  return new Map((module?.formFields||[]).map(field=>[field.id,field]));
}
async function recordFormValues(input,allowed,bucket,moduleId,existing={}){
  if(input===undefined)return existing;
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length>100)throw Error();
  const values={...existing};
  for(const [id,value] of Object.entries(input)){
    if(!formFieldId.test(id)||typeof value!=='string'||value.length>1000)throw Error();
    const field=allowed.get(id);
    if(!field){
      if(!Object.hasOwn(existing,id)||existing[id]!==value)throw Error();
      continue;
    }
    const clean=value.trim();
    if(field.type==='select'&&clean&&!field.options.includes(clean)&&existing[id]!==clean)throw Error();
    if(field.type==='image'&&clean&&existing[id]!==clean){
      if(!formFieldId.test(clean))throw Error();
      const image=await bucket.head(sharedRoot+'form-images/'+moduleId+'/'+clean);
      if(!image)throw Error();
    }
    values[id]=clean;
  }
  return values;
}
function validFormChoice(config,key,value,previous){
  const field=config?.formControls?.[key];
  return field?.type!=='select'||!value||value===previous||field.options.includes(value);
}
async function scheduleRoute(request,bucket,isProject,leader){
  const key=sharedRoot+(isProject?'project-schedule.json':'work-schedule.json');
  if(!['GET','PUT'].includes(request.method))return json({error:'Phương thức không hợp lệ.'},405);
  if(request.method==='PUT'&&!sameOrigin(request))return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
  const current=await bucket.get(key);
  const revision=current?.etag||'0';
  if(request.method==='GET'){
    const tag='"'+revision+'"';
    if(request.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers:{...noCache,ETag:tag}});
    const shifts=current?await current.json():[];
    return Response.json({shifts,revision},{headers:{...noCache,ETag:tag}});
  }
  const conflict=()=>json({error:'Lịch vừa thay đổi ở cửa sổ khác. Đóng hộp chỉnh sửa rồi thử lại.'},409);
  if(request.headers.get('If-Match')!==revision)return conflict();
  let shifts;
  try{
    const body=await request.text();
    if(body.length>(isProject?2000000:400000))throw Error();
    shifts=JSON.parse(body);
    if(!Array.isArray(shifts)||shifts.length>2000)throw Error();
    const ids=new Set(),time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const prior=new Map((current?await current.json():[]).map(shift=>[shift.id,shift]));
    const moduleId=isProject?'project':'schedule';
    const config=await configuredOverviewModule(bucket,moduleId);
    const allowed=configuredFormFields(config);
    const teams=new Map(scheduleTeamsFor(isProject,config?.scheduleTeams)
      .map(({id,name})=>[id,name]));
    const rows=[];
    for(const {id,date,title,start,end,team,participants='',content='',formValues} of shifts){
      if(typeof id!=='string'||!/^[a-f\d-]{36}$/i.test(id)||ids.has(id)||
        typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date).toISOString().slice(0,10)!==date||
        typeof title!=='string'||!title.trim()||title.length>120||
        !time.test(start)||!time.test(end)||start>=end||
        !(teams.has(team)||(prior.has(id)&&prior.get(id).team===team))||
        (isProject&&(typeof participants!=='string'||participants.length>500||typeof content!=='string'||content.length>2000)))throw Error();
      ids.add(id);
      const previous=prior.get(id);
      if(!validFormChoice(config,'title',title.trim(),previous?.title)||
        (isProject&&(!validFormChoice(config,'participants',participants.trim(),previous?.participants)||
          !validFormChoice(config,'content',content.trim(),previous?.content))))throw Error();
      const values=await recordFormValues(formValues,allowed,bucket,moduleId,previous?.formValues);
      const teamName=teams.get(team)||previous?.teamName;
      rows.push({id,date,title:title.trim(),start,end,...(team===undefined?{}:{team}),...(teamName?{teamName}:{}),
        ...(isProject?{participants:participants.trim(),content:content.trim()}:{}),
        ...(Object.keys(values).length?{formValues:values}:{})});
    }
    if(!leader&&[...prior.keys()].some(id=>!ids.has(id)))return leaderOnly();
    shifts=rows;
  }catch{return json({error:isProject?'Công việc chưa hợp lệ. Kiểm tra đội, ngày, tên công việc và giờ bắt đầu/kết thúc.':'Ca làm chưa hợp lệ. Kiểm tra đội, ngày, tên ca và giờ bắt đầu/kết thúc.'},400);}
  const saved=await bucket.put(key,JSON.stringify(shifts),{onlyIf:current?{etagMatches:revision}:{etagDoesNotMatch:'*'}});
  return saved?json({shifts,revision:saved.etag}):conflict();
}
async function shrinkageRoute(request,bucket,admin,leader){
  const key=sharedRoot+'shrinkage-registrations.json';
  if(request.method==='GET'){
    const current=await bucket.get(key),revision=current?.etag||'0';
    const tag='"'+revision+'"';
    const headers={...noCache,ETag:tag};
    if(request.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers});
    const registrations=current?await current.json():[];
    return Response.json({registrations},{headers});
  }
  const creating=request.method==='POST',deleting=request.method==='DELETE';
  if(!creating&&!deleting&&request.method!=='PUT')return json({error:'Phương thức không hợp lệ.'},405);
  if(!creating&&!admin)return json({error:'Bạn không có quyền thay đổi đơn nghỉ này.'},403);
  if(!sameOrigin(request))return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
  let registration,version,formValues;
  try{
    const data=await request.json();
    const {id,agent,start,end,type,note,replacement='',dateOnly=false,teamId=''}=data;
    const types=data.types??[type];
    if(typeof id!=='string'||!formFieldId.test(id.toLowerCase()))throw Error();
    version=data.version??null;formValues=data.formValues;
    if(deleting)registration={id};
    else{
      if(!admin&&(!dateOnly||!teamId||data.version!=null||data.status!=null&&data.status!=='pending'))
        return json({error:'Agent chỉ được gửi đơn nghỉ mới ở trạng thái chờ duyệt.'},403);
      const team=data.team;
      const status=admin?(data.status??(creating?'pending':null)):'pending';
      const validText=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;
      const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)&&new Date(value+'Z').toISOString().slice(0,16)===value;
      if(!validText(agent,120)||!validText(team,120)||typeof teamId!=='string'||teamId.length>50||!validDate(start)||!validDate(end)||start>=end||
        !Array.isArray(types)||!types.length||types.length>2||new Set(types).size!==types.length||
        types.some(value=>typeof value!=='string'||!/^[a-z0-9-]{1,50}$/.test(value))||
        typeof dateOnly!=='boolean'||(dateOnly&&(!start.endsWith('T00:00')||!end.endsWith('T23:59')))||
        typeof note!=='string'||note.length>2000||(creating&&dateOnly&&(!note.trim()||note.length>500))||
        typeof replacement!=='string'||replacement.length>120||!['pending','approved','rejected'].includes(status))throw Error();
      registration={id,agent:agent.trim(),team:team.trim(),teamId,start,end,type:types[0],types,note:note.trim(),replacement:replacement.trim(),status,
        ...(dateOnly?{dateOnly:true,days:countLeaveDays(start.slice(0,10),end.slice(0,10))}:{})};
    }
  }catch{return json({error:'Thông tin đăng ký chưa hợp lệ. Kiểm tra các trường và khoảng thời gian.'},400);}

  const module=deleting?null:await configuredOverviewModule(bucket,'shrinkage');
  if(!leader&&(deleting||registration.status!=='pending'))return leaderOnly();
  if(!leader&&module?.hidden)return json({error:'Mục đăng ký nghỉ đã ẩn.'},403);
  const allowed=configuredFormFields(module);
  const teams=module?.leaveTeams??defaultLeaveTeams;
  const availableTypes=new Map((module?.leaveTypes??defaultLeaveTypes).map(({id,name})=>[id,name]));
  const nextVersion=crypto.randomUUID();
  for(let attempt=0;attempt<4;attempt++){
    const current=await bucket.get(key),registrations=current?await current.json():[];
    const existing=registrations.find(item=>item.id===registration.id);
    if(!leader&&existing&&existing.status!=='pending'&&!creating)return leaderOnly();
    const requestedTeam=deleting?null:teams.find(team=>registration.teamId?team.id===registration.teamId:
      team.name===registration.team||team.id===scheduleTeam(registration.team));
    const normalized=requestedTeam?{...registration,teamId:requestedTeam.id,team:requestedTeam.name}:registration;
    if(creating&&existing){
      const sameEntry=Object.entries(normalized).every(([field,value])=>field==='status'||field==='team'&&normalized.teamId||
        JSON.stringify(existing[field]??(field==='teamId'?leaveRegistrationTeam(existing):field==='types'?[existing.type]:field==='replacement'?'':undefined))===JSON.stringify(value));
      const sameFields=formValues===undefined||(formValues&&typeof formValues==='object'&&!Array.isArray(formValues)&&
        Object.entries(formValues).every(([key,value])=>typeof value==='string'&&existing.formValues?.[key]===value.trim()));
      if(sameEntry&&sameFields)return json({registration:existing});
      return json({error:'Đăng ký này đã được lưu với nội dung khác.'},409);
    }
    if(!creating){
      if(!existing)return deleting?new Response(null,{status:204,headers:noCache}):json({error:'Không tìm thấy đăng ký.'},404);
      if((existing.version??null)!==version)return json({error:'Đăng ký vừa thay đổi. Mở lại biểu mẫu để xem bản mới nhất.'},409);
    }
    if(!deleting){
      const previousTeam=existing&&leaveRegistrationTeam(existing);
      if(normalized.teamId&&!requestedTeam&&normalized.teamId!==previousTeam)
        return json({error:'Team này không còn trong danh sách. Hãy mở lại biểu mẫu.'},400);
      const agentType=module?.formControls?.agent?.type;
      const hasRoster=(!agentType||agentType==='select')&&requestedTeam?.agents.length>0;
      const unchangedAgent=existing&&existing.agent===normalized.agent&&previousTeam===normalized.teamId;
      if(hasRoster&&!requestedTeam.agents.includes(normalized.agent)&&!unchangedAgent)
        return json({error:'Chọn Agent trong danh sách của team.'},400);
      if(!validFormChoice(module,'note',normalized.note,existing?.note)||
        !validFormChoice(module,'replacement',normalized.replacement,existing?.replacement))
        return json({error:'Giá trị Listdown không còn trong danh sách.'},400);
    }
    let values;
    const previousTypes=existing?.types||[existing?.type];
    if(!deleting&&registration.types.some(id=>!availableTypes.has(id)&&!previousTypes.includes(id)))
      return json({error:'Loại đơn không còn trong danh sách. Hãy mở lại biểu mẫu.'},400);
    const typeLabels=deleting?[]:registration.types.map(id=>availableTypes.get(id)||
      existing?.typeLabels?.[previousTypes.indexOf(id)]||defaultLeaveTypes.find(type=>type.id===id)?.name||id);
    try{values=deleting?{}:await recordFormValues(formValues,allowed,bucket,'shrinkage',existing?.formValues);}
    catch{return json({error:'Trường biểu mẫu không hợp lệ. Mở lại biểu mẫu và thử lại.'},400);}
    const updated={...normalized,typeLabels,version:nextVersion,...(Object.keys(values).length?{formValues:values}:{})};
    const next=deleting?registrations.filter(entry=>entry.id!==registration.id):
      creating?[updated,...registrations]:registrations.map(entry=>entry.id===updated.id?updated:entry);
    const saved=await bucket.put(key,JSON.stringify(next),{
      onlyIf:current?{etagMatches:current.etag}:{etagDoesNotMatch:'*'}
    });
    if(saved)return deleting?new Response(null,{status:204,headers:noCache}):json({registration:updated},creating?201:200);
  }
  return json({error:'Danh sách đang được cập nhật. Vui lòng thử lưu lại.'},409);
}
async function overviewFieldsRoute(request,bucket,admin){
  const key=overviewFieldsKey;
  if(!['GET','PUT'].includes(request.method))return json({error:'Phương thức không hợp lệ.'},405);
  if(request.method==='PUT'&&!sameOrigin(request))return json({error:'Nguồn yêu cầu không hợp lệ.'},403);
  const current=await bucket.get(key);
  const revision=current?.etag||'0';
  if(request.method==='GET'){
    const fields=current?await current.json():[];
    const project=fields.find(item=>item.id==='project');
    if(project?.scheduleTeams)project.scheduleTeams=scheduleTeamsFor(true,project.scheduleTeams);
    const visible=admin?fields:fields.map(item=>item.hidden?{id:item.id,hidden:true}:item);
    return json({fields:visible,revision});
  }
  const conflict=()=>json({error:'Danh sách mục vừa thay đổi. Mở lại công cụ để tải bản mới nhất.'},409);
  if(request.headers.get('If-Match')!==revision)return conflict();
  let fields;
  try{
    const body=await request.text();
    if(body.length>500000)throw Error();
    const list=JSON.parse(body);
    const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
    const moduleId=validOverviewModule;
    function nodes(entries,validId,save,limit=100){
      if(!Array.isArray(entries)||entries.length>limit)throw Error();
      const ids=new Set(),names=new Set();
      return entries.map(entry=>{
        const {id,name}=entry;
        if(typeof id!=='string'||!validId(id)||ids.has(id)||typeof name!=='string'||!name.trim()||name.length>100)throw Error();
        const clean=name.trim(),folded=clean.normalize('NFC').toLocaleLowerCase('vi');
        if(names.has(folded))throw Error();
        ids.add(id);names.add(folded);
        return {id,name:clean,...save(entry)};
      });
    }
    function fieldDefinition({value='',type='text',options},max){
      if(typeof value!=='string'||value.length>max||!['text','longtext','select','image'].includes(type))throw Error();
      const clean=value.trim();
      if(type==='text'||type==='longtext')return {value:clean,...(type==='longtext'?{type}:{})};
      if(type==='image'){
        if(clean&&!formFieldId.test(clean))throw Error();
        return {value:clean,type};
      }
      if(!Array.isArray(options)||!options.length||options.length>100||
        options.some(option=>typeof option!=='string'||!option.trim()||option.length>120))throw Error();
      const choices=options.map(option=>option.trim());
      if(new Set(choices).size!==choices.length||(clean&&!choices.includes(clean)))throw Error();
      return {value:clean,type,options:choices};
    }
    const fieldList=entries=>nodes(entries,id=>uuid.test(id),entry=>fieldDefinition(entry,3000));
    fields=nodes(list,moduleId,({id,hidden=false,fields=[],children=[],formLabels={},formFields=[],formControls={},leaveTypes,leaveTeams,scheduleTeams})=>{
      if(typeof hidden!=='boolean')throw Error();
      const cleanFields=fieldList(fields);
      const cleanChildren=nodes(children,id=>uuid.test(id),({fields=[]})=>({fields:fieldList(fields)}));
      if(!formLabels||typeof formLabels!=='object'||Array.isArray(formLabels))throw Error();
      const labels=Object.entries(formLabels).map(([key,value])=>{
        if(!Object.hasOwn(formLabelsByModule[id]||{},key)||typeof value!=='string'||!value.trim()||value.length>100)throw Error();
        return [key,value.trim()];
      });
      if(!formControls||typeof formControls!=='object'||Array.isArray(formControls))throw Error();
      const controls=Object.entries(formControls).map(([key,item])=>{
        if(!Object.hasOwn(editableFormControls[id]||{},key)||!item||!['text','longtext','select'].includes(item.type))throw Error();
        if(key==='agent')return [key,{type:item.type}];
        const max=key==='title'||key==='replacement'?120:key==='participants'?500:key==='note'?500:1000;
        const {value,options}=fieldDefinition({type:item.type,options:item.options,value:item.value},max);
        return [key,{type:item.type,...(value?{value}:{}),...(options?{options}:{})}];
      });
      const cleanFormFields=nodes(formFields,key=>Object.hasOwn(formLabelsByModule,id)&&formFieldId.test(key),
        entry=>fieldDefinition(entry,1000),24);
      if((leaveTypes!==undefined||leaveTeams!==undefined)&&id!=='shrinkage')throw Error();
      const cleanTeams=leaveTeams===undefined?undefined:nodes(leaveTeams,key=>/^[a-z0-9-]{1,50}$/.test(key),({agents=[]})=>{
        if(!Array.isArray(agents)||agents.length>200||agents.some(name=>typeof name!=='string'||!name.trim()||name.length>120))throw Error();
        const names=agents.map(name=>name.trim());
        if(new Set(names.map(name=>name.normalize('NFC').toLocaleLowerCase('vi'))).size!==names.length)throw Error();
        return {agents:names};
      },35);
      if(cleanTeams&&!['outbound','call-center'].every(key=>cleanTeams.some(item=>item.id===key)))throw Error();
      if(scheduleTeams!==undefined&&!['schedule','project'].includes(id))throw Error();
      const cleanScheduleTeams=scheduleTeams===undefined?undefined:scheduleTeamsFor(id==='project',nodes(scheduleTeams,key=>/^[a-z0-9-]{1,50}$/.test(key),()=>({}),35));
      if(cleanScheduleTeams&&id==='project'&&!['outbound','call-center'].every(key=>cleanScheduleTeams.some(team=>team.id===key)))throw Error();
      const cleanTypes=leaveTypes===undefined?undefined:nodes(leaveTypes,key=>/^[a-z0-9-]{1,50}$/.test(key),()=>({}));
      return {...(hidden?{hidden:true}:{}),...(cleanTypes?{leaveTypes:cleanTypes}:{}),...(cleanTeams?{leaveTeams:cleanTeams}:{}),...(cleanScheduleTeams?{scheduleTeams:cleanScheduleTeams}:{}),...(cleanFields.length?{fields:cleanFields}:{}),
        ...(cleanChildren.length?{children:cleanChildren}:{}),...(labels.length?{formLabels:Object.fromEntries(labels)}:{}),
        ...(cleanFormFields.length?{formFields:cleanFormFields}:{}),...(controls.length?{formControls:Object.fromEntries(controls)}:{})};
    },60);
    for(const module of fields){
      const entries=[...(module.fields||[]),...(module.formFields||[]),...(module.children||[]).flatMap(child=>child.fields)];
      const images=new Set(entries.filter(field=>field.type==='image'&&field.value).map(field=>field.value));
      for(const id of images)if(!await bucket.head(sharedRoot+'form-images/'+module.id+'/'+id))throw Error();
    }
  }catch{return json({error:'Cấu trúc không hợp lệ. Kiểm tra tên trùng, trường trống và độ dài nội dung.'},400);}
  const saved=await bucket.put(key,JSON.stringify(fields),{onlyIf:current?{etagMatches:revision}:{etagDoesNotMatch:'*'}});
  return saved?json({fields,revision:saved.etag}):conflict();
}
async function appearanceEffectsRoute(request,bucket,canEdit){
  const key=sharedRoot+'appearance-effects.json';
  if(request.method==='GET'){
    const current=await bucket.get(key);
    const revision=current?.etag||'0';
    const headers={...noCache,ETag:'"'+revision+'"'};
    if(request.headers.get('If-None-Match')===headers.ETag)return new Response(null,{status:304,headers});
    const effects=current?await current.json():{christmas:initialChristmas,textEffect:initialTextEffect};
    return Response.json({effects,revision},{headers});
  }
  if(request.method!=='PUT')return json({error:'Phương thức không hợp lệ.'},405);
  if(!canEdit||!sameOrigin(request))return json({error:'Chỉ Admin được chỉnh hiệu ứng.'},403);
  let input;
  try{
    const body=await request.text();
    if(body.length>4096)throw Error();
    input=JSON.parse(body);
  }catch{return json({error:'Cài đặt hiệu ứng không hợp lệ.'},400);}
  const {revision,christmas,textEffect}=input||{};
  if(typeof revision!=='string'||!revision||revision.length>128||
    !christmasEffects.every(([id])=>typeof christmas?.[id]==='boolean')||
    !textEffectModes.some(([mode])=>mode===textEffect?.mode)||
    !validHexColor(textEffect.from)||!validHexColor(textEffect.to))
    return json({error:'Cài đặt hiệu ứng không hợp lệ.'},400);
  const effects={
    christmas:Object.fromEntries(christmasEffects.map(([id])=>[id,christmas[id]])),
    textEffect:{mode:textEffect.mode,from:textEffect.from,to:textEffect.to}
  };
  const saved=await bucket.put(key,JSON.stringify(effects),{
    onlyIf:revision==='0'?{etagDoesNotMatch:'*'}:{etagMatches:revision}
  });
  return saved?json({effects,revision:saved.etag}):json({error:'Hiệu ứng vừa được cập nhật. Mở lại bảng chỉnh để tải bản mới nhất.'},409);
}
async function qualityReportsRoute(request,bucket,team,canEdit,leader){
  const key=sharedRoot+'quality-reports/'+team+'.json';
  if(request.method==='GET'){
    const current=await bucket.get(key),revision=current?.etag||'0';
    const headers={...noCache,ETag:'"'+revision+'"'};
    if(request.headers.get('If-None-Match')===headers.ETag)return new Response(null,{status:304,headers});
    return Response.json({weeks:current?await current.json():[],revision},{headers});
  }
  if(request.method!=='PUT')return json({error:'Phương thức không hợp lệ.'},405);
  if(!canEdit||!sameOrigin(request))return json({error:'Chỉ Admin được chỉnh báo cáo QA.'},403);
  let input;
  try{
    const body=await request.text();
    if(body.length>100000)throw Error();
    input=JSON.parse(body);
  }catch{return json({error:'Dữ liệu báo cáo không hợp lệ.'},400);}
  const {revision,week:report,renameFrom,renameTo}=input||{};
  const {week,overall,channels,agents}=report||{};
  const validWeek=value=>typeof value==='string'&&value.length>0&&value.length<=80&&
    value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value);
  if(Object.hasOwn(input||{},'deleteWeek')){
    if(!leader)return leaderOnly();
    if(!validWeek(input.deleteWeek)||typeof revision!=='string')return json({error:'Tuần không hợp lệ.'},400);
    const current=await bucket.get(key);
    if(!current||current.etag!==revision)return json({error:'Báo cáo vừa đổi. Tải lại trước khi xóa.'},409);
    const weeks=await current.json(),next=weeks.filter(item=>item.week!==input.deleteWeek);
    if(next.length===weeks.length)return json({error:'Không tìm thấy báo cáo tuần.'},404);
    const saved=await bucket.put(key,JSON.stringify(next),{onlyIf:{etagMatches:revision}});
    return saved?json({weeks:next,revision:saved.etag}):json({error:'Báo cáo vừa đổi.'},409);
  }
  const renaming=renameFrom!==undefined||renameTo!==undefined;
  const metrics=['ur','capacity','workload','aht','volume'];
  const name=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=max;
  const validNumber=(value,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max;
  const validList=(rows,max,valid)=>Array.isArray(rows)&&rows.length<=max&&rows.every(valid);
  if(typeof revision!=='string'||!revision||revision.length>128)
    return json({error:'Kiểm tra tuần báo cáo, chỉ số và điểm QA.'},400);
  if(renaming&&(!validWeek(renameFrom)||!validWeek(renameTo)))
    return json({error:'Kiểm tra tên báo cáo tuần.'},400);
  if(!renaming&&(!validWeek(week)||
    !(overall===null||overall&&metrics.every(metric=>validNumber(overall[metric],metric==='ur'?1000:10000000)))||
    !validList(channels,30,row=>row&&name(row.name,80)&&validNumber(row.percent,100))||
    !validList(agents,500,row=>row&&name(row.name,120)&&validNumber(row.score,100)&&
      typeof row.id==='string'&&/^[a-f0-9-]{36}$/.test(row.id)&&
      (row.rating===undefined||['good','medium','bad'].includes(row.rating)))||
    new Set(agents.map(row=>row.id)).size!==agents.length||
    channels.reduce((sum,row)=>sum+row.percent,0)>100.000001))
    return json({error:'Kiểm tra tuần báo cáo, chỉ số và điểm QA.'},400);
  const current=await bucket.get(key);
  const conflict=()=>json({error:'Báo cáo vừa đổi. Mở lại bảng để tải bản mới nhất.'},409);
  if((current?.etag||'0')!==revision)return conflict();
  const weeks=current?await current.json():[];
  if(!leader&&!renaming){
    const previousWeek=weeks.find(row=>row.week===week);
    if(previousWeek&&!retainsRecords(previousWeek.agents||[],agents))return leaderOnly();
  }
  const previous=renaming?weeks.find(row=>row.week===renameFrom):null;
  if(renaming&&!previous)return json({error:'Không tìm thấy báo cáo tuần cần đổi tên.'},404);
  if(renaming&&renameTo!==renameFrom&&weeks.some(row=>row.week===renameTo))
    return json({error:'Tên báo cáo tuần này đã tồn tại.'},409);
  const clean=renaming?{...previous,week:renameTo}:{
    week,overall:overall&&Object.fromEntries(metrics.map(metric=>[metric,overall[metric]])),
    channels:channels.map(row=>({name:row.name.trim(),percent:row.percent})),
    agents:agents.map(({id,name,score,rating})=>({id,name:name.trim(),score,...(rating?{rating}:{})}))
  };
  if(!renaming){
    const config=await configuredOverviewModule(bucket,'quality');
    const existing=weeks.find(row=>row.week===week)?.formValues;
    try{
      const values=await recordFormValues(report.formValues,configuredFormFields(config),bucket,'quality',existing);
      if(Object.keys(values).length)clean.formValues=values;
    }catch{return json({error:'Kiểm tra các trường bổ sung của báo cáo.'},400);}
  }
  const replacedWeek=renaming?renameFrom:week;
  const next=[clean,...weeks.filter(row=>row.week!==replacedWeek)].sort((a,b)=>b.week.localeCompare(a.week,'vi',{numeric:true}));
  if(next.length>156)return json({error:'Mỗi nhóm lưu tối đa 156 tuần.'},400);
  const saved=await bucket.put(key,JSON.stringify(next),{
    onlyIf:current?{etagMatches:revision}:{etagDoesNotMatch:'*'}
  });
  return saved?json({weeks:next,revision:saved.etag}):conflict();
}
export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    const pdfPath='/assets/pdfjs-5.6.205/';
    if(url.pathname.startsWith(pdfPath)){
      const name=url.pathname.slice(pdfPath.length);
      if(!Object.hasOwn(pdfAssets,name))return new Response(null,{status:404});
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
      const mime=name.endsWith('.mjs')?'text/javascript; charset=utf-8':name.endsWith('.wasm')?'application/wasm':'text/plain; charset=utf-8';
      const body=request.method==='HEAD'?null:new Response(Uint8Array.from(atob(pdfAssets[name]),c=>c.charCodeAt(0))).body.pipeThrough(new DecompressionStream('gzip'));
      return new Response(body,{headers:{'Content-Type':mime,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}});
    }
    const user=request.headers.get('oai-authenticated-user-id');
    const editing=request.headers.get('X-Hotline-Admin')==='1';
    let role=null;
    try{
      if(url.pathname.startsWith('/api/admin/'))return await adminRoute(request,env,url.pathname.slice('/api/admin/'.length));
      if(editing||!url.pathname.startsWith('/api/'))role=await sessionRole(request,env);
    }catch{
      if(url.pathname.startsWith('/api/'))return json({error:'Chưa thể xác thực Admin. Vui lòng thử lại.'},503);
    }
    if(editing&&!role)return json({error:'Phiên Admin đã hết hạn.'},401);
    const admin=Boolean(role&&editing),leader=admin&&role==='leader';
    if(['/','/hotline','/index.html'].includes(url.pathname)&&request.method==='GET'){
      const section=url.searchParams.get('khu');
      const requestedModule=url.pathname==='/hotline'?'hotline':
        section||((url.searchParams.has('muc')||url.searchParams.get('quanly')==='1')?
          (url.searchParams.get('muc')==='outbound'?'outbound':'hotline'):null);
      if(requestedModule){
        const config=await env.BUCKET.get(overviewFieldsKey);
        if(config&&(await config.json()).some(module=>module.id===requestedModule&&module.hidden))
          return new Response('Mục đã được ẩn.',{status:404,headers:noCache});
      }
      // Keep the workbook engine for Excel tools and complete offline HTML exports.
      const workspace=url.pathname==='/hotline'||section==='outbound'||url.searchParams.has('muc')||url.searchParams.get('quanly')==='1';
      const view=section==='project'?'schedule':section;
      const pane=!workspace&&Object.hasOwn(hubModules,view)?hubModules[view]:'';
      let rendered=page.replace('<!--EXCEL-->',()=>workspace||section==='quality'?spreadsheet:'')
        .replace('/*LAPSER_MODULE*/',()=>workspace&&(section==='outbound'||url.searchParams.has('muc'))?lapserModule:'')
        .replace('/*HUB_MODULE*/',()=>pane);
      if(role)rendered=rendered.replace('data-edition="site"','data-admin="allowed" data-role="'+role+'" data-edition="site"');
      return new Response(rendered,{headers:{...noCache,'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com"}});
    }
    if(url.pathname==='/api/tickets'||url.pathname.startsWith('/api/tickets/')){
      try{
        const config=await env.BUCKET.get(overviewFieldsKey);
        if(config&&(await config.json()).some(module=>module.id==='tickets'&&module.hidden))
          return json({error:'Mục đã được ẩn.'},404);
        return await ticketApi(request,env,admin,leader)
      }catch{return json({error:'Không thể xử lý Ticket. Vui lòng thử lại.'},503)}
    }
    const shrinkageApi=url.pathname==='/api/shrinkage';
    const newLeave=shrinkageApi&&request.method==='POST';
    const leaveImage=request.method==='PUT'&&/^\/api\/form-images\/shrinkage\/[a-f0-9-]+$/.test(url.pathname);
    if(!['GET','HEAD'].includes(request.method)&&(!sameOrigin(request)||(!admin&&!newLeave&&!leaveImage)))
      return json({error:'Cần bật chế độ Admin để thực hiện thao tác này.'},403);
    const legacyDocument=url.pathname==='/api/data/legacy';
    const legacyAttachment=url.pathname.startsWith('/api/legacy-attachments/');
    const documentApi=url.pathname==='/api/data'||url.pathname==='/api/data/backup'||legacyDocument;
    const projectScheduleApi=url.pathname==='/api/project-schedule';
    const scheduleApi=projectScheduleApi||url.pathname==='/api/schedule';
    const overviewFieldsApi=url.pathname==='/api/overview-fields';
    const appearanceEffectsApi=url.pathname==='/api/appearance-effects';
    const qualityReportsApi=/^\/api\/quality-reports\/(call-center|outbound)$/.exec(url.pathname);
    const formImage=/^\/api\/form-images\/([a-z0-9-]+)\/([a-f0-9-]+)$/.exec(url.pathname);
    if(!leader&&!['GET','HEAD'].includes(request.method)&&(overviewFieldsApi||appearanceEffectsApi))return leaderOnly();
    if(!leader&&(legacyDocument||legacyAttachment||url.pathname==='/api/data/backup'))
      return json({error:'Chức năng này dành cho Admin.'},403);
    if (!formImage && !qualityReportsApi && !appearanceEffectsApi && !overviewFieldsApi && !shrinkageApi && !scheduleApi && !documentApi && !legacyAttachment && url.pathname!==base && !url.pathname.startsWith(base+'/')) return new Response(null,{status:404});
    if((legacyDocument||legacyAttachment)&&(!user||request.method!=='GET'))
      return json({error:'Đăng nhập tài khoản ChatGPT để truy cập bản lưu cũ.'},401);
    const legacyUser=encodeURIComponent(user||'');
    const prefix='u-'+legacyUser+'/';
    try {
      if(formImage)return await formImageRoute(request,env.BUCKET,formImage[1],formImage[2],admin);
      if(qualityReportsApi)return await qualityReportsRoute(request,env.BUCKET,qualityReportsApi[1],admin,leader);
      if(appearanceEffectsApi)return await appearanceEffectsRoute(request,env.BUCKET,admin);
      if(overviewFieldsApi)return await overviewFieldsRoute(request,env.BUCKET,admin);
      if(shrinkageApi)return await shrinkageRoute(request,env.BUCKET,admin,leader);
      if(scheduleApi)return await scheduleRoute(request,env.BUCKET,projectScheduleApi,leader);
      if(legacyDocument){
        const root='documents/'+legacyUser+'/';
        if(!await env.BUCKET.head(root+'head'))return json({error:'Tài khoản này chưa có bản lưu cũ.'},404);
        return await documentRoute(request,env.BUCKET,root,prefix,false);
      }
      if(documentApi)return await documentRoute(request,env.BUCKET,sharedDocuments,null,url.pathname.endsWith('/backup'),leader);
      if (url.pathname===base && request.method==='GET') {
        return json([]);
      }
      const parts=url.pathname.slice((legacyAttachment?'/api/legacy-attachments':base).length+1).split('/');
      const [item,id]=parts;
      if(parts.length!==2 || !(item==='~uploads'||seed.items.some(row=>row.id===item)) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id||''))return json({error:'Tệp không hợp lệ.'},404);
      const key=legacyAttachment?(item==='~uploads'?'uploads/'+legacyUser+'/'+id:prefix+item+'/'+id):sharedRoot+'uploads/'+id;
      if (request.method==='PUT'||request.method==='DELETE') {
        if(!sameOrigin(request))return json({error:'Yêu cầu không hợp lệ.'},403);
        if(request.method==='DELETE'||item!=='~uploads')return json({error:'Vui lòng tải lại trang để cập nhật tệp và bản sao lưu.'},409);
        const name=url.searchParams.get('name')||'';
        const size=Number(request.headers.get('Content-Length')),ext=name.split('.').pop().toLowerCase();
        if(!name.includes('.') || !Object.hasOwn(types,ext) || new TextEncoder().encode(name).length>240 || /[\\/\u0000-\u001f\u007f]/.test(name))
          return json({error:'Tên hoặc định dạng tệp chưa được hỗ trợ.'},400);
        if(url.searchParams.has('total'))return await receiveUploadPart(request,env.BUCKET,key,id,name,types[ext]);
        if(!Number.isSafeInteger(size)||size<=0||!request.body)return json({error:'Tệp trống hoặc thiếu kích thước.'},400);
        if(size>limit)return json({error:'Mỗi tệp tối đa 25 MB.'},413);
        const object=await env.BUCKET.put(key,request.body,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:types[ext]},customMetadata:{name}});
        return object?json({id,name,type:types[ext],size:object.size,remoteItem:item},201):json({error:'ID tệp đã tồn tại.'},409);
      }
      if (request.method!=='GET' && request.method!=='HEAD')return new Response(null,{status:405});
      const info=await env.BUCKET.head(key);
      if(!info)return json({error:'Tệp đã bị gỡ.'},404);
      const {name,type,size}=metadata(info);
      const disposition=url.searchParams.has('download')||!(type==='application/pdf'||/^(image|video)\//.test(type))?'attachment':'inline';
      const headers={...noCache,'Accept-Ranges':'bytes','Content-Type':type,'Content-Length':String(size),
        'Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))};
      const range=request.headers.get('Range');
      let segment;
      if(range){
        const match=/^bytes=(\d*)-(\d*)$/.exec(range);
        const start=match?.[1]?Number(match[1]):Math.max(0,size-Number(match?.[2]));
        const end=match?.[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
        if(!match||(!match[1]&&!match[2])||start>=size||end<start)return new Response(null,{status:416,headers:{...noCache,'Content-Range':'bytes */'+size}});
        segment={offset:start,length:end-start+1};
        headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
        headers['Content-Length']=String(segment.length);
      }
      let body=null;
      if(request.method==='GET'){
        const object=await env.BUCKET.get(key,segment?{range:segment}:undefined);
        if(!object)return json({error:'Tệp đã bị gỡ.'},404);
        body=object.body;
      }
      return new Response(body,{status:segment?206:200,headers});
    } catch (error) {
      console.error('Hotline storage request failed', {route:documentApi?'data':'attachments',method:request.method,bucketBound:!!env.BUCKET,errorType:error?.name});
      return json({error:'Kho tệp tạm thời chưa sẵn sàng. Vui lòng thử lại.'},503);
    }
  }
};
