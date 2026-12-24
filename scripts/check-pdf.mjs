import {localStore} from './local-db.mjs';
import worker from '../dist/server/index.js';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';

const env=localStore();
const request=(path,options)=>worker.fetch(new Request('https://test.invalid'+path,options),env,{});
const html=readFileSync('index.html','utf8');
const assets=html.match(/const assets='(\/assets\/pdfjs-[\d.]+\/)'/)[1];
for(const name of readdirSync('vendor/pdfjs')){
  const res=await request(assets+name);
  assert.equal(res.status,200,name);
  const mime=name.endsWith('.mjs')?'text/javascript':name.endsWith('.wasm')?'application/wasm':'text/plain';
  assert.equal(res.headers.get('Content-Type').split(';')[0],mime);
  assert.ok(readFileSync('vendor/pdfjs/'+name).equals(Buffer.from(await res.arrayBuffer())),name);
}
assert.equal((await request(assets+'constructor')).status,404);
const id='12345678-1234-4567-aaaa-111111111111';
const path='/api/attachments/~uploads/'+id;
const file=Buffer.from('%PDF-1.7\n%%EOF');
const name='Tài liệu mẫu.PDF';
env.BUCKET.head=async key=>key.endsWith('/'+id)?{key,size:file.length,customMetadata:{name},httpMetadata:{contentType:'application/pdf'}}:null;
env.BUCKET.get=async (key,{range}={})=>({body:range?file.subarray(range.offset,range.offset+range.length):file});
const pdf=await request(path);
assert.equal(pdf.status,200);
assert.equal(pdf.headers.get('content-type'),'application/pdf');
assert.match(pdf.headers.get('content-disposition'),/^inline;/);
assert.deepEqual(Buffer.from(await pdf.arrayBuffer()),file);
const part=await request(path,{headers:{Range:'bytes=0-4'}});
assert.equal(part.status,206);
assert.equal(await part.text(),'%PDF-');
async function checkDownload(href,filename,bytes){
  const res=await request(href);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('content-disposition'),"attachment; filename*=UTF-8''"+encodeURIComponent(filename));
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
}

const slice=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
const h=(tag,props,children=[])=>({tag,...props,children,append(child){children.push(child)}});
const opened=[],images=[],details=[];
const display=Function('h','openPdf','openImg','openOtherFile',[
  "const hostedEdition=true,location={protocol:'https:'},DATA={},norm=x=>String(x||'').toLowerCase(),imageSource=item=>item.img,fieldMeta=()=>null,ui=x=>x,toolIcon=()=>null;",
  slice('const attachmentTypes =','function validateAttachment('),
  slice('function usesGalleryFiles(','function previewGestures('),
  'return displayAttachments;'
].join('\n'))(h,(...args)=>opened.push(args),(...args)=>images.push(args),entry=>details.push(entry));
const root=h('div'),remote={id,remoteItem:'~uploads',name,size:file.length};
const data='data:application/pdf;base64,'+file.toString('base64');
display(root,{attachments:[remote,{name:'Embedded.pdf',data},{...remote,name:'Original.docx'}]});
const [hosted,embedded,word]=root.children[0].children.filter(x=>x.class==='attach-file').map(row=>row.children[0].children[2]);
assert.equal(hosted.tag,'button');
assert.equal(hosted.children[1].text,'Xem trước');
hosted.onclick();
embedded.onclick();
assert.deepEqual(opened,[[path,name],[data,'Embedded.pdf']]);
assert.equal(word.tag,'button');
word.onclick();
assert.equal(details[0].name,'Original.docx');
const header=Function('h',[
  'const ui=x=>x,toolIcon=()=>null,recordAction=()=>null,actionIcons={export:""},closeIcon="";',
  slice('function previewHeader(', 'function openOtherFile('),
  'return previewHeader;'
].join('\n'))(h);
for(const [src,title] of [...opened,[details[0].source,details[0].name]]){
  const link=header({},src,title).children.find(child=>child?.tag==='a');
  assert.equal(link.download,title);
  assert.equal(link.href,src===path?path+'?download=1':src);
  assert.equal(link['aria-label'],'Tải xuống');
  if(title===name)await checkDownload(link.href,name,file);
}
const gallery=h('div'),png='data:image/png;base64,AAAA';
display(gallery,{tab:'bt',title:'Chart',img:path,_preview:{path:'thumb'},attachments:[{name:'New.png',data:png}]});
const galleryRows=gallery.children[0].children.filter(x=>x.class==='attach-file');
assert.equal(galleryRows.length,2);
for(const row of galleryRows)row.children[0].children[2].onclick();
assert.deepEqual(images,[[path,'Chart'],[png,'New.png']]);
for(const item of [root,gallery]){
  for(const row of item.children[0].children.filter(x=>x.class==='attach-file')){
    assert.ok(row.children[0].children.every(child=>child.tag!=='a'&&!child.download));
  }
}
const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=','base64');
const originalName='Ảnh bảng trải.png';
env.BUCKET.head=async key=>({key,size:photo.length,customMetadata:{name:originalName},httpMetadata:{contentType:'image/png'}});
env.BUCKET.get=async ()=>({body:photo});
const imageLink=header({},images[0][0],images[0][1]).children[2];
assert.equal(imageLink.href,path+'?download=1');
await checkDownload(imageLink.href,originalName,photo);
assert.equal(header({},png,'New.png').children[2].href,png);
console.log('PDF preview, byte ranges, reader assets and original-file downloads inside the viewer passed');
