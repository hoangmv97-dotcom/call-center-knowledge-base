import {mkdirSync,readFileSync,writeFileSync,cpSync} from 'node:fs';
import {Script} from 'node:vm';
import {page,spreadsheet,hubModules,lapserModule} from '../build.mjs';

const data={
  title:'Nghiệp Vụ Hotline',sub:'Tra Cứu Nội Bộ',foot:'Bản thử nghiệm · Chỉ sử dụng dữ liệu mẫu',
  tabs:{nv:{l:'Nghiệp Vụ Hotline'},outbound:{l:'Always On Project',workspace:'outbound'}},
  items:[
    {tab:'nv',id:'sample-qr',title:'R31 - Nhập sai ký tự mã QR',cat:'Lỗi Trên Reward App',desc:'Vui lòng kiểm tra và nhập lại mã QR.'},
    {tab:'nv',id:'sample-ticket',title:'Tiếp nhận yêu cầu hỗ trợ',cat:'Hướng dẫn',desc:'Mở Call Center Ticket để tạo và theo dõi yêu cầu mẫu.'},
    ...['Lapser','Loyalty','New User'].map((title,i)=>({id:'demo-'+i,title,tab:'outbound',cat:'Always On Project'}))
  ]
};
const read=p=>readFileSync(p,'utf8');
const api=read('preview/local.js')
  .replace('/*MODEL*/',()=>read('tickets/model.js'))
  .replace('/*VALIDATE*/',()=>read('tickets/validate.js').split('// List indices')[0]);
// Identify the published build without exposing environment values or server code.
const ref=process.env.VERCEL_GIT_COMMIT_SHA||'';
const version='v102'+(/^[a-f0-9]{40}$/i.test(ref)?' · '+ref.slice(0,7):'');
const html=page
  .replace(/(<script type="application\/json" id="data">)[\s\S]*?<\/script>/,(_,start)=>start+JSON.stringify(data)+'</script>')
  .replace('<!--EXCEL-->',()=>spreadsheet)
  .replace('/*LAPSER_MODULE*/',()=>lapserModule)
  .replace('/*HUB_MODULE*/',()=>Object.values(hubModules).join('\n'))
  .replace("input('attachment','','file','multiple')","input('attachment','','file','multiple disabled')")
  .replace("'+fileLimits()+'","Tệp đính kèm không khả dụng trong bản thử.")
  .replace('<script id="app">',()=>'<script id="app">\n'+api+'\n')
  .replace(/function adminButton\(\)\{[\s\S]*?\n\}/,'function adminButton(){return null}')
  .replace(/function appFetch\(url,options=\{\}\)\{[\s\S]*?\n\}/,'function appFetch(url,options){return previewRequest(url,options)}')
  .replace("fetch('/api/overview-fields')","previewRequest('/api/overview-fields')")
  .replace("hostedEdition&&isLeader?row(ui('Phân quyền Admin')","false?row(ui('Phân quyền Admin')")
  .replace("hostedEdition&&(isLeader||!mayManage)?row","false?row")
  .replace(/<title>.*?<\/title>/,'<title>Bản thử nghiệm · Call Center Expertise</title>')
  .replace('<body>','<body><div role="note" style="padding:.35rem .65rem;text-align:center;background:var(--tint);color:var(--fg);font-size:.88rem"><b>Bản thử nghiệm '+version+'</b> · Chỉ dùng dữ liệu mẫu. Thay đổi lưu trên trình duyệt này.</div>');
if(!html.includes('return previewRequest(url,options)')||!html.includes('function adminButton(){return null}')||!html.includes('data-edition="site"')||html.includes('/*HUB_MODULE*/')||html.includes('/*LAPSER_MODULE*/'))throw Error('Incomplete preview');
const app=html.match(/<script id="app">([\s\S]*?)<\/script>/)[1];
new Script(app);
for(const fn of ['renderHub','mountTickets','renderSchedule','renderShrinkage','renderQualityReports',
  'renderOperationalReports','openLeadScript']){
  if(!app.includes('function '+fn+'('))throw Error('Missing module in Vercel build: '+fn);
}
const config=JSON.parse(read('vercel.json'));
if(config.outputDirectory!=='dist/preview'||!config.rewrites?.some(r=>r.source==='/hotline'&&r.destination==='/index.html')){
  throw Error('Vercel must serve the assembled application at / and /hotline');
}
const out='dist/preview';
mkdirSync(out,{recursive:true});
writeFileSync(out+'/index.html',html);
cpSync('vendor/pdfjs',out+'/assets/pdfjs-5.6.205',{recursive:true});
