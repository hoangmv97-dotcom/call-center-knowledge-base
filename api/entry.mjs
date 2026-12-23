// Keep Cloudflare as the authority for rendered views, permissions and shared data.
// Never proxy the caller's host, Vercel cookies, authorization or identity headers.
const upstream = 'https://nghiep-vu-hotline-vitadairy.thanhdoan-110901.chatgpt.site';
const production = 'https://call-center-knowledge-base.vercel.app';
const appCookie = /^__Host-(?:hotline_admin|ticket_device)(?:_embed)?=/;
const inbound = ['accept','content-type','if-match','if-none-match','range','x-hotline-admin','x-ticket'];
const outbound = ['content-type','content-disposition','content-range','accept-ranges',
  'content-security-policy','etag','last-modified','x-file-size','x-ticket-email','retry-after'];
const privateHeaders = {'Cache-Control':'private, no-store','Vercel-CDN-Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const error = (status,message) => Response.json({error:message},{status,headers:privateHeaders});

function targetFor(url) {
  // Vercel may expose the original path or the rewritten function path.
  let path = url.pathname;
  if (path === '/api/entry') {
    const route = url.searchParams.get('__route');
    if (!route) return null;
    path = route === 'home' ? '/' : '/' + route;
  }
  url.searchParams.delete('__route');
  const target = new URL(upstream);
  target.pathname = path;
  target.search = url.search;
  if (['/','/index.html','/hotline'].includes(target.pathname)) return target;
  if (/^\/api\/(?:admin|tickets|data|attachments|legacy-attachments|form-images|quality-reports|overview-fields|appearance-effects|shrinkage|schedule|project-schedule)(?:\/|$)/.test(target.pathname)) return target;
  return null;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const target = targetFor(url);
    if (!target) return error(404,'Không tìm thấy.');
    const {method,headers:src} = request;
    const read = method === 'GET' || method === 'HEAD';
    const page = !target.pathname.startsWith('/api/');
    const deleteLeave = method === 'DELETE' && target.pathname === '/api/shrinkage';
    if (!read && (page || (!deleteLeave && !['POST','PUT'].includes(method)))) return error(405,'Phương thức không hợp lệ.');
    // Check the browser origin before translating it for the Worker's same-origin guard.
    // Preview deployments must not mutate live records.
    if (!read && (url.origin !== production || src.get('origin') !== production ||
      (src.has('sec-fetch-site') && src.get('sec-fetch-site') !== 'same-origin'))) {
      return error(403,'Nguồn yêu cầu không hợp lệ.');
    }
    const headers = new Headers({'accept-encoding':'identity'});
    for (const name of inbound) if (src.has(name)) headers.set(name,src.get(name));
    const cookies = (src.get('cookie') || '').split(';').map(c=>c.trim()).filter(c=>appCookie.test(c));
    if (cookies.length) headers.set('cookie',cookies.join('; '));
    if (!read) headers.set('origin',upstream);
    try {
      // Buffer uploads within Vercel's request limit so the Worker gets a reliable
      // Content-Length, including for multipart forms. Stream downloads as received.
      const body = read ? undefined : await request.arrayBuffer();
      const result = await fetch(target,{
        method:page?'GET':method, headers, body, redirect:'manual',
        signal:AbortSignal.any([request.signal,AbortSignal.timeout(85000)])
      });
      if ((result.status >= 300 && result.status < 400 && result.status !== 304) ||
          (!page && result.headers.get('content-type')?.startsWith('text/html'))) {
        await result.body?.cancel();
        return error(502,'Không thể kết nối dịch vụ Hotline.');
      }
      const responseHeaders = new Headers(privateHeaders);
      for (const name of outbound) {
        if (result.headers.has(name)) responseHeaders.set(name,result.headers.get(name));
      }
      if (!result.headers.has('content-encoding') && result.headers.has('content-length')) {
        responseHeaders.set('content-length',result.headers.get('content-length'));
      }
      for (const value of result.headers.getSetCookie()) {
        if (appCookie.test(value)) responseHeaders.append('set-cookie',value);
      }
      if (method === 'HEAD') await result.body?.cancel();
      return new Response(method === 'HEAD' ? null : result.body,{status:result.status,headers:responseHeaders});
    } catch {
      return error(502,'Không thể kết nối dịch vụ Hotline. Vui lòng thử lại.');
    }
  }
};
