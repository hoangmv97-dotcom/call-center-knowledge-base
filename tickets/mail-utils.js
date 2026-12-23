'use strict';
const mailTools=(()=>{
 /*MAIL_LINK*/
 function overlap(ticket){
  const seen=new Map();
  for(const field of ['to','cc','bcc']){
   for(const address of addresses(ticket[field])){
    const key=address.toLowerCase();
    if(!seen.has(key))seen.set(key,new Set());
    seen.get(key).add(field==='to'?'To':field.toUpperCase());
   }
  }
  return Array.from(seen.values()).filter(set=>set.size>1).map(set=>[...set].join(' và ')).filter((s,i,a)=>a.indexOf(s)===i)
 }
 const mimeTypes={
  pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
  csv:'text/csv',txt:'text/plain',zip:'application/zip',mp4:'video/mp4',mp3:'audio/mpeg',
  xls:'application/vnd.ms-excel',doc:'application/msword',ppt:'application/vnd.ms-powerpoint',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'
 };
 function fileType(name){
  const ext=name.split('.').pop().toLowerCase();
  return Object.hasOwn(mimeTypes,ext)?mimeTypes[ext]:'application/octet-stream'
 }
 function canShareFiles(platform,files){
  if(!files.length||typeof platform.share!=='function'||typeof platform.canShare!=='function')return false;
  try{return platform.canShare({files})}catch{return false}
 }
 async function readFiles(t,request=fetch,progress=()=>{}){
  const names=t.files||[],files=[];
  for(const [index,name] of names.entries()){
   progress(index+1,names.length);
   const r=await request('/api/tickets/'+t.id+'/'+index+'?version='+t.version,{cache:'no-store',mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(60000)});
   if(r.status===409)throw Error('Ticket đã thay đổi. Vui lòng tải lại trang trước khi chuyển.');
   if(!r.ok||r.headers.get('Content-Type')!=='application/octet-stream')throw Error('Không đọc được tệp '+name+'.');
   const raw=new Uint8Array(await r.arrayBuffer());
   if(!raw.length||raw.length!==Number(r.headers.get('X-File-Size')))throw Error('Tệp '+name+' chưa tải đủ.');
   files.push(new File([raw],name,{type:fileType(name)}))
  }
  return files
 }
 function shareTicket(platform,t,files){
  if(files.length!==t.files.length||files.some((file,i)=>!file.size||file.name!==t.files[i])||!canShareFiles(platform,files))
   throw Error('Không thể chia sẻ đủ tệp trên thiết bị này.');
  // The system share sheet has no address fields. Never copy recipients into the body.
  return platform.share({files,title:t.subject,text:t.body})
 }
 return {link,overlap,addresses,readFiles,canShareFiles,shareTicket}
})();
