import { validate } from './validate.mjs';

const setupHtml="<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><title>TankBridge owner setup</title><link rel=\"stylesheet\" href=\"/style.css\"><script defer src=\"/owner-setup.js\"></script></head><body><main class=\"shell admin\"><p class=\"eyebrow\">TANKBRIDGE OWNER ACCESS</p><h1>Set up your inbox.</h1><div class=\"form-card\"><p>Save this dashboard key in your password manager before activating. It is not sent anywhere except this site and cannot be shown again.</p><label>Dashboard key <input id=\"key\" readonly autocomplete=\"off\" spellcheck=\"false\"></label><p><button class=\"button ghost\" id=\"copy\" type=\"button\">Copy key</button></p><button class=\"button primary\" id=\"activate\" type=\"button\" disabled>Activate my inbox</button><p id=\"result\" role=\"status\"></p><p><a href=\"/admin\">Go to the inbox ↗</a></p></div></main></body></html>";
const setupJs="const q=x=>document.getElementById(x), bootstrap=location.hash.slice(1);\nhistory.replaceState(null,'',location.pathname);\nconst key=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');\nq('key').value=key;\nq('copy').onclick=async()=>{try{await navigator.clipboard.writeText(key);q('result').textContent='Copied. Save the key somewhere private.';}catch{q('key').select();q('result').textContent='Copy the selected key and save it somewhere private.';}};\nq('activate').disabled=!/^[0-9a-f]{48}$/.test(bootstrap);\nif(q('activate').disabled)q('result').textContent='Open the full one-time setup link you received.';\nq('activate').onclick=async()=>{\n q('activate').disabled=true;\n try{\n  const r=await fetch('/api/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({bootstrap,key})});\n  const p=await r.json();if(!r.ok)throw Error(p.error);\n  q('result').textContent='Inbox activated. Use the saved key when you open the inbox.';\n }catch(e){q('result').textContent=e.message||'Please try again.';q('activate').disabled=false;}\n};";
const columns = 'id,kind,name,company,phone,email,city,specs,quantity,needed_by,notes,created_at';
const security = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin'};
const json = (status, value) => Response.json(value,{status,headers:security});
const enc = new TextEncoder();

async function sha(value) {
  const bytes=await crypto.subtle.digest('SHA-256',enc.encode(value));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function equal(a,b) {
  if (!a || !b || a.length!==b.length) return false;
  let delta=0;
  for(let i=0;i<a.length;i++)delta|=a.charCodeAt(i)^b.charCodeAt(i);
  return delta===0;
}
async function credential(env) {
  if(typeof env.ADMIN_TOKEN==='string' && env.ADMIN_TOKEN.length>=24)return await sha(env.ADMIN_TOKEN);
  const row=await env.DB.prepare('SELECT owner_hash FROM tankbridge_settings WHERE id=1').first();
  return row?.owner_hash || '';
}
async function owner(request, env) {
  const token=request.headers.get('Authorization')||'';
  if(!token.startsWith('Bearer ') || token.length>256)return false;
  return equal(await sha(token.slice(7)),await credential(env));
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
      if (path==='/setup' && request.method==='GET')return new Response(setupHtml,{headers:{...security,'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
      if (path==='/owner-setup.js' && request.method==='GET')return new Response(setupJs,{headers:{...security,'Content-Type':'text/javascript; charset=utf-8'}});
      if(path==='/api/setup' && request.method==='POST'){
        if(origin!==url.origin || (typeof env.ADMIN_TOKEN==='string' && env.ADMIN_TOKEN.length>=24))return json(403,{error:'This setup link is unavailable.'});
        const ip=request.headers.get('CF-Connecting-IP')||'local';
        if(!(await env.ADMIN_LIMIT.limit({key:ip})).success)return json(429,{error:'Too many attempts. Try again in a minute.'});
        let parsed;try{parsed=await readJSON(request);}catch{return json(400,{error:'Invalid setup request.'});}
        const {bootstrap,key}=parsed.value||{};
        if(parsed.error||!(/^[0-9a-f]{48}$/.test(typeof bootstrap==='string'?bootstrap:''))||!(/^[0-9a-f]{64}$/.test(typeof key==='string'?key:'')))return json(400,{error:'Invalid setup request.'});
        const out=await env.DB.prepare('UPDATE tankbridge_settings SET owner_hash=?, bootstrap_hash=NULL, expires_at=NULL WHERE id=1 AND owner_hash IS NULL AND bootstrap_hash=? AND expires_at>?')
          .bind(await sha(key),await sha(bootstrap),Date.now()).run();
        return out.meta?.changes===1?json(200,{ok:true}):json(403,{error:'This setup link is invalid, expired, or already used.'});
      }
      if(path==='/api/enquiries' && request.method==='POST'){
        if(env.INTAKE_OPEN!=='true' && !(await owner(request,env)))return json(403,{error:'Public enquiries are not open yet.'});
        if(!await credential(env))return json(403,{error:'Public enquiries are not open yet.'});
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
        const js='window.TANKBRIDGE_API=window.location.origin;window.TANKBRIDGE_INTAKE_OPEN='+Boolean(env.INTAKE_OPEN==='true' && await credential(env))+';';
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
