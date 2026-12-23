const assert = require('node:assert/strict');
const {test} = require('node:test');
const create = require('./logic.js');
function fixture(other={}) {
  let time = 10000, stored = null;
  const state = {}, messages = [];
  const storage = {getItem:()=>stored,setItem:(k,v)=>stored=v};
  const s = create({state, storageKey:'test', storage, now:()=>time,
    columns:['name','phone','batch','a','b','c','d','e'],showToast:m=>messages.push(m),...other});
  return {...s,state,messages,tick:ms=>time+=ms};
}
test('8 cột, UTF-8, dấu phẩy, xuống dòng, loại trùng theo đợt',()=>{
  const f=fixture(), result=f.processImportRawData([
    'name,phone,batch,a,b,c,d,e',
    ',090-123.45 67,,"thử, 1",2,3,4,5',
    'An,+84901234567,,1,2,3,4,5',
    '"Lan\nAnh",84901234567,B2,1,2,3,4,5',
    'A,abc,,1,2,3,4,5','A,123'
  ].join('\r\n'));
  assert.equal(result.added,2);
  assert.equal(result.duplicates,1);
  assert.equal(result.invalid,2);
  const [first,second]=f.state.leads;
  assert.equal(first.name,'anh/chị');assert.equal(first.batch,'B202612-W3');
  assert.equal(first.phone,'090-123.45 67');assert.equal(first.a,'thử, 1');assert.equal(second.name,'Lan\nAnh');
  assert.equal(f.processImportRawData('An\t0901234567\tB2\t1\t2\t3\t4\t5').duplicates,1);
  assert.match(f.messages[0],/trùng 1/);
});
test('Không tự đoán thứ tự 8 cột',()=>{
 const f=fixture({columns:null});
 assert.equal(f.processImportRawData(',0901234567,,1,2,3,4,5').ok,false);
 assert.equal(f.state.leads.length,0);
});
test('Chia lượt, chia theo tỷ trọng, khóa sau bước xem trước, hết hạn',()=>{
 const f=fixture(), ids=[1,2,3,4,5,6], agents=['A','B'];
 f.state.leads=ids.map(id=>({id}));
 assert.deepEqual(f.computeQuickAssignPlan(ids,agents).map(x=>x.toAgent),['A','B','A','B','A','B']);
 f.state.agentWeights={A:2};
 const plan=f.computeQuickAssignPlan(ids,agents);
 assert.equal(plan.filter(l=>l.toAgent==='A').length,4);
 assert.equal(f.acquireLeadLock(1,'C'),true);
 assert.equal(f.acquireLeadLock(1,'B'),false);
 assert.equal(f.releaseLeadLock(1,'B'),false);
 assert.equal(f.updateLeadAgent(1,'B'),false);
 assert.equal(f.confirmQuickAssign(plan).changed,5);
 assert.equal(f.state.assignmentHistory.length,5);
 assert.equal(f.state.assignmentHistory[0].mode,'weighted');
 f.tick(300000);assert.ok(f.acquireLeadLock(1,'B'));assert.ok(f.releaseLeadLock(1));
 for(let i=0;i<510;i++) f.updateLeadAgent(1,agents[i%2]);
 assert.equal(f.state.assignmentHistory.length,500);
 assert.equal(f.state.assignmentHistory.at(-1).toAgent,'B');
});
test('Khôi phục dữ liệu cũ, thiếu dung lượng chỉ thử lại một lần',()=>{
 let attempts=0;
 const f=fixture({storage:{getItem:()=>'{"leads":[{"id":1}]}',setItem:()=>{if(++attempts===1)throw new DOMException('','QuotaExceededError')}}});
 f.loadState();assert.deepEqual(f.state.leads[0].answers,{});assert.deepEqual(f.state.notes,{});
 f.state.assignmentHistory=[{leadId:0},{leadId:1}];
 assert.ok(f.saveState());assert.equal(attempts,2);
 assert.deepEqual(f.state.assignmentHistory,[{leadId:1}]);
});
test('Không ghi đè khi tệp lưu cũ hỏng',()=>{
 let wrote=false;
 const f=fixture({storage:{getItem:()=>'{',setItem:()=>wrote=true}});
 f.loadState();assert.equal(f.saveState(),false);assert.equal(wrote,false);
});
test('POST đủ 5 khóa, GET nhập dữ liệu và bảo toàn câu trả lời',async()=>{
 const url='https://example.invalid/survey';
 const record={phone:'0901234567',name:'Lan',answers:{q:'mới'}};
 const f=fixture({fetch:async (u,init)=>{
  assert.equal(init.headers.Authorization,'Bearer mock');
  if(init.method==='POST') assert.deepEqual(Object.keys(JSON.parse(init.body)),['batch','exportedAt','leads','locks','history']);
  return Response.json({leads:[record]});
 }});
 const sync=f.SurveySync;
 f.state.leads=[{id:'id1',phone:'+84901234567',answers:{q:'cũ'}}];
 f.state.answers.id1={q:'cũ'};
 assert.ok((await sync.pushWebhook(url,'mock')).ok);
 assert.equal((await sync.pullWebhook(url,'mock')).updated,1);
 assert.equal(f.state.leads[0].name,'Lan');
 assert.equal(f.state.leads[0].answers.q,'cũ');
 assert.equal(sync.exportPayload().leads[0].answers.q,'cũ');
 await sync.pullWebhook(url,'mock',{overwriteAnswers:true});
 assert.equal(sync.exportPayload().leads[0].answers.q,'mới');
 assert.equal(f.state.leads.length,1);
});
test('Lỗi mạng, HTTP và quá thời gian chờ',async()=>{
 for(const fetch of [async()=>{throw Error('offline')},async()=>new Response('',{status:503}),
  (u,{signal})=>new Promise((res,rej)=>signal.addEventListener('abort',()=>rej(Error('timeout'))))]){
   const f=fixture({fetch});
   const result=await f.SurveySync.pullWebhook('https://example.invalid','mock',{timeoutMs:5});
   assert.equal(result.ok,false);assert.equal(f.messages.length,1);
 }
});
test('Lapser nhận mảng dòng đã ánh xạ, giữ Agent, nhận thêm trường và bỏ trùng',()=>{
 const cols=['number','phone','name','product','date','province','batch','agent'];
 const f=fixture({columns:()=>cols});
 const samples=[{number:'1',phone:'0900000011',name:'Mẫu A',product:'SP A',date:'15/12/2026',province:'Hà Nội',batch:'B1',agent:''},
   {phone:'+84900000011',batch:'B1'},{phone:'0900000012',batch:'B1',agent:'Agent C'}];
 const result=f.processImportRawData(samples);
 assert.equal(result.added,2);assert.equal(result.duplicates,1);
 assert.equal(f.state.leads[1].agent,'Agent C');
 assert.equal(f.state.assignmentHistory[0].mode,'import');
 cols.push('custom');
 assert.equal(f.processImportRawData('1\t0900000011\tA\tS\tD\tHuế\tB2\tT\tTest').added,1);
 assert.equal(f.state.leads[2].custom,'Test');
});
test('Lapser webhook nhận 8 cột và giữ câu trả lời có sẵn',()=>{
 const cols=['number','phone','name','product','date','province','batch','agent'];
 const header=['No.','Phone','Customer Name','Last Product','Date','Province','Batch','Agent'];
 const f=fixture({columns:()=>cols,headerKey:n=>cols[header.indexOf(n)]});
 const sync=f.SurveySync;
 assert.equal(sync.importPayload({values:[header,['1','0900000011','Mẫu','SP','22/12/2026','Hà Nội','B1','A']]}).added,1);
 const lead=f.state.leads[0];
 lead.answers={feedback:'Đã trả lời'};
 assert.equal(sync.importPayload([{Phone:'84900000011',Batch:'B1','Customer Name':'Mẫu A',answers:{feedback:'Mới'}}]).updated,1);
 assert.equal(lead.name,'Mẫu A');assert.equal(lead.answers.feedback,'Đã trả lời');
});
