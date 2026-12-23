 const addresses=value=>(value||'').split(/[,;]/).map(s=>s.trim()).filter(Boolean);
 const crlf=text=>text.replace(/\r\n?|\n/g,'\r\n');
 function link(t,web=false){
  // Use the same mailto payload in both handlers. No recipient or text is dropped.
  const encodeList=v=>addresses(v).map(s=>encodeURIComponent(s).replaceAll('%40','@')).join(',');
  const fields=[];
  if(t.cc)fields.push('cc='+encodeList(t.cc));
  if(t.bcc)fields.push('bcc='+encodeList(t.bcc));
  fields.push('subject='+encodeURIComponent(t.subject),'body='+encodeURIComponent(crlf(t.body)));
  const mailto='mailto:'+encodeList(t.to)+'?'+fields.join('&');
  const url=web?'https://outlook.office.com/mail/deeplink/compose?mailtouri='+encodeURIComponent(mailto):mailto;
  return {url,long:url.length>1950}
 }
