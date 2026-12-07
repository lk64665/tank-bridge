import { validate } from './validate.mjs';

const columns = 'id,kind,name,company,phone,email,city,specs,quantity,needed_by,notes,created_at';
const security = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin'};
const json = (status, value) => Response.json(value,{status,headers:security});
const enc = new TextEncoder();

async function owner(request, env) {
  if (typeof env.ADMIN_TOKEN !== 'string' || env.ADMIN_TOKEN.length < 24) return false;
  const token = request.headers.get('Authorization') || '';
  if (!token.startsWith('Bearer ') || token.length > 256) return false;
  const [a,b] = await Promise.all([token,'Bearer '+env.ADMIN_TOKEN].map(async str=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(str)))));
  let delta=0;
  for(let i=0;i<a.length;i++) delta|=a[i]^b[i];
  return delta===0;
}

async function readJSON(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return {error:415};
  if (!request.body || Number(request.headers.get('Content-Length'))>8192) return {error:413};
  const reader=request.body.getReader();
  const buf=new Uint8Array(8192);let offset=0;
  while(true) {
    const {done,value}=await reader.read();
    if(done)break;
    if(offset+value.length>buf.length){await reader.cancel();return {error:413};}
    buf.set(value,offset);offset+=value.length;
  }
  return {value:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,offset)))};
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url), path=url.pathname;
    const origin=request.headers.get('Origin');
    if(path.startsWith('/api/') && origin && origin!==url.origin) return json(403,{error:'This origin is not allowed.'});
    try {
      if(path==='/health' && request.method==='GET') {
        await env.DB.prepare('SELECT id FROM tankbridge_leads LIMIT 1').first();
        return json(200,{ok:true});
      }
      if(path==='/api/admin/leads' && request.method==='GET') {
        const ip=request.headers.get('CF-Connecting-IP') || 'local';
        if(!(await env.ADMIN_LIMIT.limit({key:ip})).success) return json(429,{error:'Too many attempts. Try again in a minute.'});
        if(!(await owner(request,env))) return json(401,{error:'Invalid dashboard key.'});
        const {results:leads}=await env.DB.prepare('SELECT '+columns+' FROM tankbridge_leads ORDER BY created_at DESC LIMIT 100').all();
        return json(200,{leads});
      }
      if(path==='/api/enquiries' && request.method==='POST'){
        if(env.INTAKE_OPEN!=='true' && !(await owner(request,env)))return json(403,{error:'Public enquiries are not open yet.'});
        if(typeof env.ADMIN_TOKEN!=='string' || env.ADMIN_TOKEN.length<24)return json(503,{error:'Enquiries are temporarily unavailable.'});
        const ip=request.headers.get('CF-Connecting-IP') || 'local';
        if(!(await env.ENQUIRY_LIMIT.limit({key:ip})).success)return json(429,{error:'Too many enquiries. Try again in a minute.'});
        let vals;
        try {
          const parsed=await readJSON(request);
          if(parsed.error)return json(parsed.error,{error:parsed.error===415?'Expected a JSON enquiry.':'Request is too large.'});
          vals=validate(parsed.value);
        } catch(error){return json(400,{error:error instanceof SyntaxError || error instanceof TypeError?'Invalid request.':error.message});}
        await env.DB.prepare('INSERT INTO tankbridge_leads ('+columns+') VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals).run();
        return json(201,{reference:vals[0]});
      }
      if(path==='/api/' || path.startsWith('/api/') || path==='/health')return json(404,{error:'Not found.'});
      if(path==='/config.js' && request.method==='GET'){
        const js='window.TANKBRIDGE_API=window.location.origin;window.TANKBRIDGE_INTAKE_OPEN='+Boolean(env.INTAKE_OPEN==='true' && typeof env.ADMIN_TOKEN==='string' && env.ADMIN_TOKEN.length>=24)+';';
        return new Response(js,{headers:{...security,'Content-Type':'text/javascript; charset=utf-8'}});
      }
      if(path==='/admin' || path==='/admin.html' || path==='/admin/'){
        const asset=await env.ASSETS.fetch(request);
        const headers=new Headers(asset.headers);
        for(const [key,value] of Object.entries({...security,'X-Robots-Tag':'noindex, nofollow'}))headers.set(key,value);
        return new Response(asset.body,{status:asset.status,headers});
      }
      return env.ASSETS.fetch(request);
    }catch(error){
      console.error(error.name);
      return json(503,{error:'Service unavailable. Try again shortly.'});
    }
  }
};
