import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {timingSafeEqual} from 'node:crypto';
const bodyLimit=32*1024*1024;
const failure=(res,status,msg)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store','Connection':'close'});res.end(JSON.stringify({error:msg}));};
function validSecret(value,expected){
  if(typeof value!=='string'||typeof expected!=='string'||expected.length<32)return false;
  const a=Buffer.from(value),b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function makeHttpServer(app,env,publicOrigin){
  const origin=new URL(publicOrigin);
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('HOTLINE_BACKEND_ORIGIN must be an HTTPS origin');
  return createServer({requestTimeout:120000,headersTimeout:15000,maxHeaderSize:16384},async(req,res)=>{
    try{
      if(!validSecret(req.headers['x-hotline-gateway'],env.HOTLINE_GATEWAY_SECRET))return failure(res,403,'Nguồn yêu cầu không hợp lệ.');
      if(!req.url?.startsWith('/')||req.url.startsWith('//'))return failure(res,400,'Đường dẫn không hợp lệ.');
      const url=new URL(req.url,origin);
      if(url.origin!==origin.origin)return failure(res,400,'Đường dẫn không hợp lệ.');
      const headers=new Headers();
      for(let i=0;i<req.rawHeaders.length;i+=2){
        const name=req.rawHeaders[i].toLowerCase();
        if(!['host','connection','transfer-encoding','authorization','oai-authenticated-user-id','oai-authenticated-user-email','cf-connecting-ip','x-forwarded-for','x-forwarded-host'].includes(name))headers.append(name,req.rawHeaders[i+1]);
      }
      const read=req.method==='GET'||req.method==='HEAD';
      const declared=Number(headers.get('content-length')||0);
      if(declared>bodyLimit)return failure(res,413,'Dữ liệu quá lớn.');
      let body;
      if(!read){
        const chunks=[];let size=0;
        for await(const chunk of req){
          size+=chunk.length;
          if(size>bodyLimit)return failure(res,413,'Dữ liệu quá lớn.');
          chunks.push(chunk);
        }
        body=Buffer.concat(chunks,size);
      }
      const request=new Request(url,{method:req.method,headers,body:read?undefined:body});
      const response=await app.fetch(request,env);
      const out={};
      for(const [key,value] of response.headers){
        if(!['set-cookie','transfer-encoding','connection'].includes(key))out[key]=value;
      }
      const cookies=response.headers.getSetCookie();if(cookies.length)out['set-cookie']=cookies;
      res.writeHead(response.status,out);
      if(req.method==='HEAD'||!response.body)return res.end();
      await pipeline(Readable.fromWeb(response.body),res);
    }catch(e){if(!res.headersSent)failure(res,500,'Dịch vụ Hotline gặp lỗi.');else res.destroy();console.error('PC gateway request failed:',e?.name);}
  });
}
