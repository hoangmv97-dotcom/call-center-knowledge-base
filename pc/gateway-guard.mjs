// Authenticated gateway adapter. The existing app Worker retains all business/role checks.
const encoder=new TextEncoder();
const jsonError=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store'}});
async function equalSecret(a,b){
  if(typeof a!=='string'||typeof b!=='string'||b.length<32||a.length>1024)return false;
  const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
  const [x,y]=await Promise.all([digest(a),digest(b)]);
  let diff=0;
  for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  return diff===0;
}
export function protectWorker(app){
  return {
    async fetch(request,env,ctx){
      if(!await equalSecret(request.headers.get('x-hotline-gateway'),env.HOTLINE_GATEWAY_SECRET))
        return jsonError(403,'Nguồn yêu cầu không hợp lệ.');
      // Do not serve seed/empty production records until migration verification is complete.
      if(env.HOTLINE_DATA_READY!=='1'||!env.DB||!env.BUCKET||!env.HOTLINE_SESSION_SECRET)
        return jsonError(503,'Dịch vụ Hotline đang bảo trì. Vui lòng thử lại sau.');
      const headers=new Headers(request.headers);
      for(const name of ['x-hotline-gateway','oai-authenticated-user-id','oai-authenticated-user-email','authorization'])headers.delete(name);
      return app.fetch(new Request(request,{headers}),env,ctx);
    }
  };
}
