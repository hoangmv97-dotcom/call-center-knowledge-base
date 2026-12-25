import test from 'node:test';
import assert from 'node:assert/strict';
import {protectWorker} from '../cloudflare/gateway-guard.mjs';
const secret='test-only-'+ 'x'.repeat(40);
const env={HOTLINE_GATEWAY_SECRET:secret,HOTLINE_DATA_READY:'1',HOTLINE_SESSION_SECRET:'test-only',DB:{},BUCKET:{}};
const workerOrigin='https://worker.example.invalid';
test('direct requests and missing gateway configuration fail closed',async()=>{
 let called=0;
 const worker=protectWorker({fetch(){called++;return Response.json({ok:true})}});
 for(const key of [undefined,'wrong','x'.repeat(2000)]){
  const r=await worker.fetch(new Request(workerOrigin,{headers:key?{'x-hotline-gateway':key}:{}}),env);
  assert.equal(r.status,403);
 }
 assert.equal((await worker.fetch(new Request(workerOrigin,{headers:{'x-hotline-gateway':secret}}),{...env,HOTLINE_GATEWAY_SECRET:undefined})).status,403);
 assert.equal(called,0);
});
test('migration not ready or missing data bindings never invokes the app',async()=>{
 const worker=protectWorker({fetch(){assert.fail('app must not be called')}});
 for(const changes of [{HOTLINE_DATA_READY:'0'},{DB:null},{BUCKET:null},{HOTLINE_SESSION_SECRET:null}]){
  const r=await worker.fetch(new Request(workerOrigin,{headers:{'x-hotline-gateway':secret}}),{...env,...changes});
  assert.equal(r.status,503);
 }
});
test('approved gateway retains app cookies, request method and role markers; strips secrets and untrusted identity',async()=>{
 const worker=protectWorker({async fetch(request,bindings){
  assert.equal(bindings,env);
  assert.equal(request.method,'POST');
  assert.equal(request.headers.get('origin'),workerOrigin);
  assert.equal(request.headers.get('cookie'),'__Host-hotline_admin=example');
  assert.equal(request.headers.get('x-hotline-admin'),'1');
  for(const name of ['x-hotline-gateway','oai-authenticated-user-id','oai-authenticated-user-email','authorization'])assert.equal(request.headers.has(name),false);
  assert.deepEqual(await request.json(),{id:'test'});
  return Response.json({ok:true});
 }});
 const request=new Request(workerOrigin+'/api/data',{method:'POST',headers:{origin:workerOrigin,cookie:'__Host-hotline_admin=example','x-hotline-admin':'1','x-hotline-gateway':secret,'oai-authenticated-user-id':'fake','oai-authenticated-user-email':'fake','authorization':'fake','content-type':'application/json'},body:JSON.stringify({id:'test'})});
 assert.equal((await worker.fetch(request,env)).status,200);
});
