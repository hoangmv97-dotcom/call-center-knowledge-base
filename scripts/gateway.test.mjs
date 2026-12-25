import test from 'node:test';
import assert from 'node:assert/strict';
import gateway from '../api/entry.mjs';

const origin='https://call-center-knowledge-base.vercel.app';
const backend='https://backend.example.invalid';
const gatewaySecret='test-only-'+ 'x'.repeat(40);
process.env.HOTLINE_BACKEND_ORIGIN=backend;
process.env.HOTLINE_GATEWAY_SECRET=gatewaySecret;
const send=(path,options={},site=origin)=>gateway.fetch(new Request(site+path,options));

test('view and API paths, search, conditional requests, no proxy of platform credentials',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async(target,init)=>{
    assert.equal(target.origin,backend);
    assert.equal(init.redirect,'manual');
    assert.equal(init.headers.get('x-hotline-gateway'),gatewaySecret);
    assert.equal(init.headers.get('cookie'),'__Host-hotline_admin=example');
    for(const name of ['authorization','oai-authenticated-user-id','oai-authenticated-user-email','x-forwarded-host'])
      assert.equal(init.headers.has(name),false);
    return new Response('ok',{headers:{'cache-control':'public','set-cookie':'other=omit'}});
  });
  for(const [input,expected] of [
    ['/','/'],['/api/entry?__route=home&khu=tickets','/?khu=tickets'],
    ['/hotline','/hotline'],['/api/entry?__route=hotline','/hotline'],
    ['/?khu=outbound&muc=outbound','/?khu=outbound&muc=outbound'],
    ['/api/entry?__route=api%2Ftickets&fields=1','/api/tickets?fields=1'],
    ['/api/data?__route=api/data','/api/data']
  ]){
    const r=await send(input,{headers:{cookie:'_vercel=x; __Host-hotline_admin=example; other=a',
      'x-hotline-gateway':'caller-value',authorization:'omit','oai-authenticated-user-id':'omit','oai-authenticated-user-email':'omit','x-forwarded-host':'omit'}});
    assert.equal(await r.text(),'ok');
    assert.equal(mock.mock.calls.at(-1).arguments[0].href,backend+expected);
    assert.match(r.headers.get('cache-control'),/no-store/);
    assert.equal(r.headers.has('set-cookie'),false);
  }
});

test('POST preserves multipart bodies and app cookies, including device and session cookies',async t=>{
  t.mock.method(globalThis,'fetch',async(target,init)=>{
    const r=new Request(target,init);
    assert.equal(r.headers.get('origin'),backend);
    assert.equal(r.headers.get('x-ticket'),'1');
    assert.equal(r.method,'POST');
    const data=await r.formData();
    assert.equal(await data.get('file').text(),'nội dung');
    const result=Response.json({ok:true});
    for(const name of ['__Host-ticket_device','__Host-ticket_device_embed','__cf_bm'])
      result.headers.append('set-cookie',name+'=example; HttpOnly; Secure; Path=/');
    return result;
  });
  const body=new FormData();
  body.append('file',new Blob(['nội dung']),'example.txt');
  const r=await send('/api/tickets',{method:'POST',headers:{origin,'x-ticket':'1'},body});
  assert.equal(r.status,200);
  assert.equal(r.headers.getSetCookie().length,2);
  assert.ok(r.headers.getSetCookie().every(c=>c.startsWith('__Host-ticket_device')&&c.includes('HttpOnly')));
});
test('reject untrusted writes, preview writes and unrelated paths before contacting the origin',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response());
  for(const headers of [{},{origin:'https://example.invalid'},{origin,'sec-fetch-site':'cross-site'}])
    assert.equal((await send('/api/admin/login',{method:'POST',headers})).status,403);
  assert.equal((await send('/api/data',{method:'PUT',headers:{origin}},'https://preview.invalid')).status,403);
  for(const path of ['/worker.mjs','/api/entry?__route=/other.invalid','/api/unknown','/api/entry'])
    assert.equal((await send(path)).status,404);
  assert.equal(mock.mock.callCount(),0);
});
test('HEAD, 304, byte ranges and upstream redirects',async t=>{
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(init.method==='HEAD')return new Response(null,{headers:{etag:'"3"'}});
    if(init.headers.get('if-none-match')==='"3"')return new Response(null,{status:304});
    if(init.headers.get('range')==='bytes=0-2')
      return new Response('PDF',{status:206,headers:{'content-range':'bytes 0-2/9','content-type':'application/pdf'}});
    return Response.redirect('https://example.invalid/');
  });
  assert.equal((await send('/api/data',{method:'HEAD'})).headers.get('etag'),'"3"');
  assert.equal((await send('/api/data',{headers:{'if-none-match':'"3"'}})).status,304);
  const r=await send('/api/attachments/a/b',{headers:{range:'bytes=0-2'}});
  assert.equal(r.status,206);
  assert.equal(r.headers.get('content-range'),'bytes 0-2/9');
  assert.equal(await r.text(),'PDF');
  assert.equal((await send('/')).status,502);
});

test('forward leave cancellation to role checks only for same-origin production requests',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url.pathname,'/api/shrinkage');
    assert.equal(init.method,'DELETE');
    assert.equal(init.headers.get('origin'),backend);
    assert.equal(init.headers.get('x-hotline-admin'),'1');
    assert.deepEqual(await new Response(init.body).json(),{id:'test'});
    return new Response(null,{status:204});
  });
  const options={method:'DELETE',headers:{origin,'x-hotline-admin':'1'},body:JSON.stringify({id:'test'})};
  assert.equal((await send('/api/shrinkage',options)).status,204);
  assert.equal((await send('/api/data',options)).status,405);
  assert.equal((await send('/api/shrinkage',options,'https://preview.invalid')).status,403);
  assert.equal(mock.mock.callCount(),1);
});

test('missing or invalid backend configuration fails closed without fetching',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response());
  try {
    for(const origin of ['', 'http://backend.invalid','https://user:pw@backend.invalid','https://backend.invalid/path','https://backend.invalid/?query=x','https://legacy.chatgpt.site','https://call-center-knowledge-base.vercel.app']){
      process.env.HOTLINE_BACKEND_ORIGIN=origin;
      assert.equal((await send('/')).status,503);
    }
    process.env.HOTLINE_BACKEND_ORIGIN=backend;
    delete process.env.HOTLINE_GATEWAY_SECRET;
    assert.equal((await send('/')).status,503);
    assert.equal(mock.mock.callCount(),0);
  } finally {
    process.env.HOTLINE_BACKEND_ORIGIN=backend;
    process.env.HOTLINE_GATEWAY_SECRET=gatewaySecret;
  }
});
test('upstream HTML error is not served as the application',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('<h1>Site not found</h1>',{status:404,headers:{'Content-Type':'text/html'}}));
  const res=await send('/');
  assert.equal(res.status,502);
  assert.match(res.headers.get('content-type'),/application\/json/);
  assert.doesNotMatch(await res.text(),/Site not found/);
});
