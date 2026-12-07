import http from 'node:http';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';

const schema = 'id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, company TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL, city TEXT NOT NULL, specs TEXT NOT NULL, quantity INTEGER, needed_by TEXT NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL';
const columns = 'id,kind,name,company,phone,email,city,specs,quantity,needed_by,notes,created_at';
const config = process.env;
const origin = config.FRONTEND_ORIGIN || '';
const admin = config.ADMIN_TOKEN || '';
const preview = config.INTAKE_MODE === 'preview';
if ((config.RENDER || config.NODE_ENV === 'production') && (!config.DATABASE_URL || !admin || admin.length < 24 || !origin)) {
  throw Error('Production requires DATABASE_URL, FRONTEND_ORIGIN, and a random ADMIN_TOKEN of at least 24 characters.');
}
const store = await (async () => {
  if (config.DATABASE_URL) {
    const { Pool } = await import('pg');
    const pool = new Pool({connectionString:config.DATABASE_URL,connectionTimeoutMillis:5000,max:5});
    await pool.query('CREATE TABLE IF NOT EXISTS tankbridge_leads (' + schema + ')');
    return {
      health: () => pool.query('SELECT 1'),
      add: values => pool.query('INSERT INTO tankbridge_leads (' + columns + ') VALUES (' + values.map((_,i)=>'$'+(i+1)).join(',') + ')',values),
      list: async () => (await pool.query('SELECT ' + columns + ' FROM tankbridge_leads ORDER BY created_at DESC LIMIT 100')).rows
    };
  }
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(config.SQLITE_FILE || 'tankbridge.sqlite');
  db.exec('CREATE TABLE IF NOT EXISTS tankbridge_leads (' + schema + ')');
  return {
    health: () => db.prepare('SELECT 1').get(),
    add: values => db.prepare('INSERT INTO tankbridge_leads (' + columns + ') VALUES (' + values.map(()=>'?').join(',') + ')').run(...values),
    list: () => db.prepare('SELECT ' + columns + ' FROM tankbridge_leads ORDER BY created_at DESC LIMIT 100').all()
  };
})();
const digest = x => createHash('sha256').update(x).digest();
const ownerAuthorized = req => admin && timingSafeEqual(digest(req.headers.authorization || ''),digest('Bearer '+admin));
const allowed = new Map();
const rate = key => {
  const now = Date.now();
  if (allowed.size >= 2048) for (const [k,v] of allowed) if (v.until <= now) allowed.delete(k);
  const bucket = allowed.get(key);
  if (!bucket || bucket.until <= now) {
    if (!bucket && allowed.size >= 4096) return false;
    allowed.set(key,{n:1,until:now + 600000}); return true;
  }
  return ++bucket.n <= 12;
};
function clean(obj,key,max,required=false) {
  const raw = obj[key] ?? '';
  if (typeof raw !== 'string') throw Error('Check ' + key + '.');
  const val = raw.trim();
  if (val.length > max || (required && !val)) throw Error('Check ' + key + '.');
  return val;
}
function validate(obj) {
  if (!obj || Array.isArray(obj) || typeof obj !== 'object') throw Error('Invalid request.');
  if (obj.website) throw Error('Invalid request.');
  const kind = clean(obj,'kind',12,true);
  if (!['buyer','factory'].includes(kind)) throw Error('Choose an enquiry type.');
  const phone = clean(obj,'phone',20,true), email = clean(obj,'email',160), needed = clean(obj,'needed_by',10);
  if (!/^\+?[0-9 ()-]{7,19}$/.test(phone) || phone.replace(/\D/g,'').length < 7) throw Error('Enter a valid phone number.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error('Enter a valid email.');
  if (needed && (!/^\d{4}-\d{2}-\d{2}$/.test(needed) || needed < new Date().toISOString().slice(0,10) || !Number.isFinite(Date.parse(needed)) || new Date(needed).toISOString().slice(0,10)!==needed)) throw Error('Choose a valid delivery date.');
  let quantity = null;
  if (kind==='buyer') {
    quantity = Number(obj.quantity);
    if (!Number.isInteger(quantity) || quantity<1 || quantity>10000) throw Error('Quantity must be from 1 to 10,000.');
  }
  return [randomUUID(),kind,clean(obj,'name',100,true),clean(obj,'company',150,true),phone,email,clean(obj,'city',120,true),clean(obj,'specs',200,true),quantity,kind==='buyer'?needed:'',clean(obj,'notes',1200),new Date().toISOString()];
}
const server = http.createServer(async (req,res)=>{
  const path = req.url?.split('?')[0];
  const incoming = req.headers.origin;
  const isAllowedOrigin = incoming && (incoming === origin || (!origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(incoming)));
  if (isAllowedOrigin) res.setHeader('Access-Control-Allow-Origin',incoming);
  res.setHeader('Vary','Origin');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  const send = (code,obj) => {res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj));};
  try {
    if (incoming && !isAllowedOrigin) return send(403,{error:'This site is not allowed.'});
    if (req.method==='OPTIONS') {
      if (!isAllowedOrigin) return send(403,{error:'Origin required.'});
      res.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600'});return res.end();
    }
    if (req.method==='GET' && path==='/health') {await store.health();return send(200,{ok:true});}
    if (req.method==='GET' && path==='/api/admin/leads') {
      if (!ownerAuthorized(req)) return send(401,{error:'Invalid dashboard key.'});
      return send(200,{leads:await store.list()});
    }
    if (req.method!=='POST' || path!=='/api/enquiries') return send(404,{error:'Not found.'});
    if (preview && !ownerAuthorized(req)) return send(403,{error:'Public enquiries are not open yet.'});
    const ip = config.RENDER ? (req.headers['x-forwarded-for'] || '').split(',').at(-1)?.trim() || req.socket.remoteAddress : req.socket.remoteAddress;
    if (!rate(ip)) return send(429,{error:'Too many enquiries. Try again in 10 minutes.'});
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')) return send(415,{error:'Expected JSON.'});
    let n=0;const chunks=[];
    for await (const piece of req) {n+=piece.length;if(n>8192){send(413,{error:'Request is too large.'});return;}chunks.push(piece);}
    let values;
    try { values=validate(JSON.parse(Buffer.concat(chunks).toString())); } catch(e){return send(400,{error:e instanceof SyntaxError?'Invalid request.':e.message});}
    await store.add(values);
    return send(201,{reference:values[0]});
  } catch (err) {
    console.error(err.code || err.name);
    if (!res.headersSent) send(503,{error:'Service unavailable. Try again shortly.'});
    else res.end();
  }
});
server.requestTimeout=15000;
server.headersTimeout=10000;
server.listen(Number(config.PORT||4000),'0.0.0.0');
