import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes,pbkdf2Sync} from 'node:crypto';
import {LocalD1,LocalBucket,objectSchema} from '../pc/storage.mjs';
import {makeHttpServer} from '../pc/http.mjs';
import {protectWorker} from '../pc/gateway-guard.mjs';
import app from '../dist/server/index.js';

// Integration test uses temporary, isolated, synthetic SQLite files only.
const directory=mkdtempSync(join(tmpdir(),'hotline-pc-integration-'));
const origin='https://pc-test.example.invalid';
const gatewaySecret=randomBytes(32).toString('hex');
const sessionSecret=randomBytes(32).toString('hex');
const password=randomBytes(20).toString('hex');
const salt=randomBytes(16).toString('hex');
const bootstrap=salt+'.'+pbkdf2Sync(password,salt,100000,32,'sha256').toString('hex');
let DB,BUCKET,server,endpoint;
async function open(initialize=false){
  DB=new LocalD1(join(directory,'tickets.sqlite'));
  BUCKET=new LocalBucket(join(directory,'objects.sqlite'));
  if(initialize){
    const dir=new URL('../drizzle/',import.meta.url);
    for(const f of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())DB.db.exec(readFileSync(new URL(f,dir),'utf8'));
    BUCKET.db.exec(objectSchema);
  }
  const env={DB,BUCKET,HOTLINE_GATEWAY_SECRET:gatewaySecret,HOTLINE_SESSION_SECRET:sessionSecret,HOTLINE_ADMIN_BOOTSTRAP:bootstrap,HOTLINE_DATA_READY:'1'};
  server=makeHttpServer(protectWorker(app),env,origin);
  await new Promise((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
  endpoint='http://127.0.0.1:'+server.address().port;
}
async function close(){
  if(server?.listening)await new Promise((yes,no)=>server.close(e=>e?no(e):yes()));
  if(DB){DB.close();DB=null;}
  if(BUCKET){BUCKET.close();BUCKET=null;}
}
async function call(path,{method='GET',cookie,headers={},body,expected=200}={}){
  const res=await fetch(endpoint+path,{method,headers:{origin,'x-hotline-gateway':gatewaySecret,...(cookie?{cookie}:{}),...headers},body});
  if(res.status!==expected)assert.fail(method+' '+path+' expected '+expected+' got '+res.status+' '+(await res.text()).slice(0,200));
  return res;
}
const cookieOf=r=>r.headers.getSetCookie()[0].split(';')[0];
try{
  await open(true);
  assert.equal((await fetch(endpoint+'/')).status,403);
  for(const path of ['/','/?khu=project','/?khu=tickets','/?khu=quality','/hotline']){
    const r=await call(path);assert.match(await r.text(),/data-edition="site"/);
  }
  const login=await call('/api/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'leader',password})});
  const owner=cookieOf(login);
  const adminHeaders={'x-hotline-admin':'1','content-type':'application/json','if-match':'0'};
  const shift={id:crypto.randomUUID(),date:'2026-12-24',team:'call-center',title:'Synthetic PC test',start:'09:00',end:'17:00'};
  await call('/api/project-schedule',{method:'PUT',cookie:owner,headers:adminHeaders,body:JSON.stringify([shift])});
  const project=await (await call('/api/project-schedule')).json();assert.equal(project.shifts[0].id,shift.id);
  await call('/api/project-schedule',{method:'PUT',headers:{'content-type':'application/json','if-match':project.revision},body:'[]',expected:403});
  const device=cookieOf(await call('/api/tickets',{headers:{'x-ticket':'open'}}));
  const form=new FormData();
  for(const [k,v] of Object.entries({subject:'Synthetic ticket',body:'Isolated test',name:'Agent A',creatorEmail:'test@example.org',department:'brand',team:0,priority:1,status:0}))form.set(k,v);
  form.set('attachment',new File(['test-only attachment'],'synthetic.pdf'));
  const ticket=await (await call('/api/tickets',{method:'POST',cookie:device,headers:{'x-ticket':'1'},body:form})).json();
  assert.equal(ticket.subject,'Synthetic ticket');assert.deepEqual(ticket.files,['synthetic.pdf']);
  assert.equal(await (await call('/api/tickets/'+ticket.id+'/0?version='+ticket.version,{cookie:device,headers:{'x-ticket':'1'}})).text(),'test-only attachment');
  await close();await open(false);
  const saved=await (await call('/api/project-schedule')).json();assert.deepEqual(saved,project);
  const list=await (await call('/api/tickets',{cookie:device,headers:{'x-ticket':'1'}})).json();
  assert.equal(list.length,1);assert.equal(list[0].id,ticket.id);
  assert.equal(await (await call('/api/tickets/'+ticket.id+'/0?version='+ticket.version,{cookie:device,headers:{'x-ticket':'1'}})).text(),'test-only attachment');
  const differentDevice=cookieOf(await call('/api/tickets',{headers:{'x-ticket':'open'}}));
  assert.deepEqual(await (await call('/api/tickets',{cookie:differentDevice,headers:{'x-ticket':'1'}})).json(),[]);
  await call('/api/tickets/'+ticket.id+'/0',{cookie:differentDevice,headers:{'x-ticket':'1'},expected:404});
  const adminPage=await (await call('/?khu=project',{cookie:owner})).text();assert.match(adminPage,/data-role="leader"/);
  console.log('OK: built Worker, HTTP gateway, Owner role, Project, guest Ticket, attachment and isolation after restart; temporary SQLite files only.');
}finally{await close();rmSync(directory,{recursive:true,force:true});}
