import assert from 'node:assert/strict';
import {Script,runInNewContext} from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {localStore} from './local-db.mjs';

const store=localStore();
const send=(path,method='GET')=>worker.fetch(new Request('https://test.invalid'+path,{method}),store,{});
const sheetPattern=/<script id="spreadsheet" type="application\/octet-stream">([A-Za-z0-9+/=]+)<\/script>/;
const sheet=readFileSync('index.html','utf8').match(sheetPattern)[1];
const routes=['/','/?khu=constructor','/?khu=__proto__','/index.html','/?khu=tickets','/?khu=schedule','/?khu=project','/?khu=report','/?khu=shrinkage','/?khu=custom-1'];
const excelRoutes=['/hotline','/?khu=outbound','/?khu=quality','/?muc=outbound','/?muc=sp','/?quanly=1'];
for(const path of routes.concat(excelRoutes)){
 const response=await send(path);
 assert.equal(response.status,200,path);
 const html=await response.text();
 assert.doesNotMatch(html,/christmas-scene|appearance-effects|Chỉnh Hiệu Ứng Cho Mọi Người/);
 assert.ok(html.includes('data-edition="site"'));
 assert.doesNotMatch(html,/text:\s*ui\(['"]Đóng['"]\)|btn\(['"]close['"],\s*['"]Đóng['"]\)|>Đóng<\/button>/);
 assert.ok(html.includes('closeButton(dismiss)'),path);
 assert.doesNotMatch(html,/window\.claude|askClaude|function ticketChange\(|<!--EXCEL-->|\/\*HUB_MODULE\*\/|ticket-alerts|dismissStatus|watchTickets/);
 const section=new URL(path,'https://test.invalid').searchParams.get('khu');
 for(const [fn,views] of Object.entries({mountTickets:['tickets'],renderSchedule:['schedule','project'],renderShrinkage:['shrinkage'],renderQualityReports:['quality'],renderOperationalReports:['report']})){
   assert.equal(html.includes('function '+fn+'('),views.includes(section),path+' · '+fn);
 }
 assert.match(html,/class:'nv hub-home'/);
 assert.doesNotMatch(html,/overview-home-link|sidebar-overview-title/);
 assert.ok(html.match(sheetPattern)?.[1]===(excelRoutes.includes(path)?sheet:undefined),path);
 const app=html.match(/<script id="app">([\s\S]*?)<\/script>/)[1];
 new Script(app,{filename:path});
}
// Old backups should yield normal fields without leaking style metadata into the data.
const hotline=await (await send('/hotline')).text();
assert.doesNotMatch(hotline,/field-format|Định dạng chữ|Định dạng tất cả các trường|formatControls|styleField|recordFormat|addFormatting|Gạch đầu dòng/);
// The former Outbound tab can still exist in shared data and older backups.
const navigation=hotline.slice(hotline.indexOf('const legacyHints='),hotline.indexOf('var root=document.getElementById'));
const normalize=hotline.match(/^function norm\(s\).*$/m)[0];
function visibleRecords(labels,outboundWorkspace){
 const DATA={parentOrder:Object.keys(labels),tabs:labels,items:Object.keys(labels).map(tab=>({tab}))};
 const original=structuredClone(DATA);
 const result=runInNewContext(normalize+'\n'+navigation+
   "\nsearchEverywhere=true; [TABS.map(([id])=>id),searchPool().map(item=>item.tab)]",
   {DATA,hostedEdition:true,outboundWorkspace,q:'test'});
 assert.deepEqual(DATA,original);
 return structuredClone(result);
}
const archived={l:'Always On Project',workspace:'outbound'};
const labels={nv:{l:'Hotline'},old:archived,active:{l:'Campaign',workspace:'outbound'}};
assert.deepEqual(visibleRecords(labels,true),[['active'],['active']]);
assert.deepEqual(visibleRecords(labels,false),[['nv'],['nv']]);
assert.deepEqual(visibleRecords({outbound:{l:'  ALWAYS   ON Project '}},true),[[],[]]);
const validate=runInNewContext('('+hotline.match(/^function validateDataset\(data\) \{[\s\S]*?^\}/m)[0]+')');
const clean={title:'Hotline',parentOrder:['nv'],tabs:{nv:{l:'Hotline',fieldOptions:{title:{key:'title',label:'Tiêu đề',required:true}}}},
 fields:{nv:[{key:'x_day',label:'Ngày',type:'longtext',visible:true}]},
 items:[{id:'1',tab:'nv',title:'Bản ghi',desc:'• Một\n• Hai',extra:{x_day:'14/12/2026'},attachments:[{id:'f',name:'Mẫu.pdf',remoteItem:'~uploads'}]}]};
const old=structuredClone(clean);
old.tabs.nv.fieldOptions.title.format={italic:true};
old.fields.nv[0].format={color:'#123456'};
old.items[0]._fieldStyles={x_day:{bold:true},attachments:{underline:true}};
assert.deepEqual(validate(old),clean);
assert.deepEqual(validate(structuredClone(old)),clean);
const context={};
runInNewContext(gunzipSync(Buffer.from(sheet,'base64')).toString(),context,{timeout:4500});
const X=context.XLSX;
const workbook=X.utils.book_new();
X.utils.book_append_sheet(workbook,X.utils.aoa_to_sheet([['Tuần','Điểm'],['W01',92]]),'QA');
const data=X.write(workbook,{bookType:'xlsx',type:'array'});
assert.equal(X.read(data,{type:'array'}).Sheets.QA.B2.v,92);
assert.equal((await send('/api/appearance-effects')).status,404);
const paths=['data','overview-fields','schedule','project-schedule','shrinkage','quality-reports/call-center','quality-reports/outbound'];
for(const key of paths){
 const response=await send('/api/'+key);
 assert.equal(response.status,200,key);
 assert.ok(await response.json());
 assert.equal((await send('/api/'+key,'PUT')).status,403,key);
}
// Team names belong to the saved entries. Check populated responses and revisions.
const origin='https://test.invalid';
const rows=[{team:'Hotline Team'},{team:'Outbound Team'}];
const populated={...store,BUCKET:{get:async key=>({etag:'r1',json:async()=>rows})}};
for(const [route,field] of [['schedule','shifts'],['project-schedule','shifts'],['shrinkage','registrations'],['quality-reports/outbound','weeks']]){
 const fetchPage=(method,headers)=>worker.fetch(new Request(origin+'/api/'+route,{method,headers}),populated,{});
 const res=await fetchPage('GET');
 assert.equal(res.status,200,route);
 assert.deepEqual((await res.json())[field],rows);
 assert.equal(res.headers.get('ETag'),'"r1"');
 assert.equal((await fetchPage('GET',{'If-None-Match':'"r1"'})).status,304);
 assert.equal((await fetchPage('PUT',{origin})).status,403);
}
assert.equal((await send('/api/data/backup')).status,403);
assert.equal((await send('/api/tickets')).status,401);
console.log('OK:',routes.length+excelRoutes.length,'page routes, module isolation, Excel round trip, module APIs, access checks.');

const leaveSource=readFileSync('modules/shrinkage.js','utf8');
const {leaveApprovalDraft,shouldNotifyLeave}=Function(leaveSource+';return {leaveApprovalDraft,shouldNotifyLeave}')();
const approved={status:'approved',agent:'Nguyễn Duy Linh'};
const pending={status:'pending'};
assert.equal(shouldNotifyLeave(true,pending,approved),true);
for(const args of [[true,approved,approved],[true,pending,pending],[true,pending,{status:'rejected'}],[false,pending,approved],[true,null,approved]])assert.equal(shouldNotifyLeave(...args),false);
const mail=leaveApprovalDraft(approved,['Nghỉ Phép Năm'],[['Email Agent','agent@example.org']]);
assert.equal(mail.body,'Dear Nguyễn Duy Linh,\n\nĐơn Nghỉ Phép Năm của bạn đã được duyệt.');
assert.equal(mail.to,'agent@example.org');
const multi=leaveApprovalDraft(approved,['Loại A','Loại B'],[['Email người thay thế','other@example.org']]);
assert.equal(multi.to,'');assert.match(multi.body,/Đơn Loại A và Loại B/);
const mailLink=Function(readFileSync('tickets/mail-link.js','utf8')+';return link')();
const draftURL=new URL(new URL(mailLink(mail,true).url).searchParams.get('mailtouri'));
assert.equal(draftURL.pathname,mail.to);
assert.equal(draftURL.searchParams.get('body').replaceAll('\r',''),mail.body);
console.log('OK: approval transition, correct agent, one or two leave types and Outlook draft.');

// The view preference is local, scoped to one module and optional in private browsing.
{
 const source=readFileSync('index.html','utf8');
 const prefs=new Map();
 const storage={getItem:key=>prefs.get(key),setItem:(key,value)=>prefs.set(key,value)};
 const layout=runInNewContext(source.slice(source.indexOf('function layoutPicker('),source.indexOf('function labelGridRows('))+'\nlayoutPicker',{
   ui:text=>text, localStorage:storage,
   h:()=>({children:[],append(button){this.children.push(button)}}),
   recordAction:(label,icon,click)=>({dataset:{},click,setAttribute(key,val){this[key]=val}})
 });
 const target={dataset:{}};
 const pick=(key,initial)=>layout(key,target,initial).children;
 const buttons=pick('hotline:bt','grid');
 assert.equal(target.dataset.layout,'grid');
 buttons[1].click();
 assert.deepEqual(buttons.map(b=>b['aria-pressed']),['false','true']);
 pick('hotline:sp','grid');
 assert.equal(target.dataset.layout,'grid');
 pick('hotline:bt','grid');
 assert.equal(target.dataset.layout,'list');
 storage.getItem=storage.setItem=()=>{throw Error('Storage disabled')};
 pick('hub:tickets')[0].click();
 assert.equal(target.dataset.layout,'grid');
}
