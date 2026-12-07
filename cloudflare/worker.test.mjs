import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './worker.mjs';

const origin='https://tankbridge.test';
const goodKey='synthetic-owner-key-not-a-secret';
const auth={Authorization:'Bearer '+goodKey};
const data={name:'Synthetic Tester',company:'Test company',phone:'9999999999',city:'Bathinda',specs:'5000 L'};
function setup(t){ 
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('./migrations/0001_enquiries.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('./migrations/0002_owner_setup.sql',import.meta.url),'utf8'));
 t.after(()=>db.close());
 const rate={limit:async()=>({success:true})};
 const env={
  ADMIN_TOKEN:goodKey, INTAKE_OPEN:'false', ADMIN_LIMIT:rate, ENQUIRY_LIMIT:rate,
  ASSETS:{fetch:async()=>new Response('static tankbridge')},
  DB:{prepare(sql){
    let args=[];
    const stmt=db.prepare(sql);
    const bound={bind(...vals){args=vals;return bound;},run:async()=>({meta:{changes:stmt.run(...args).changes}}),first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})};
    return bound;
  }}
 };
 const request=(path,init={})=>worker.fetch(new Request(origin+path,init),env);
 const post=(obj,headers={})=>request('/api/enquiries',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(obj)});
 return {env,request,post,db};
}
test('closed intake preserves owner-only preview; public launch writes both enquiry types',async t=>{
 const {env,request,post}=setup(t);
 assert.equal((await request('/health')).status,200);
 assert.equal((await post({...data,kind:'factory'})).status,403);
 assert.equal((await post({...data,kind:'factory'},auth)).status,201);
 env.INTAKE_OPEN='true';
 assert.equal((await post({...data,kind:'buyer',quantity:'2'})).status,201);
 assert.equal((await post({...data,kind:'buyer',quantity:0})).status,400);
 assert.equal((await post({...data,kind:'factory',website:'spam'})).status,400);
 assert.equal((await post({...data,kind:'factory',notes:'x'.repeat(9000)})).status,413);
 assert.equal((await post({...data,kind:'factory'},{Origin:'https://other.test'})).status,403);
 assert.equal((await request('/api/admin/leads')).status,401);
 const admin=await request('/api/admin/leads',{headers:auth});
 assert.equal(admin.status,200);
 assert.equal(admin.headers.get('cache-control'),'no-store');
 assert.deepEqual((await admin.json()).leads.map(x=>x.kind).sort(),['buyer','factory']);
 assert.match(await(await request('/config.js')).text(),/INTAKE_OPEN=true/);
 assert.equal((await request('/admin')).headers.get('X-Robots-Tag'),'noindex, nofollow');
 env.ENQUIRY_LIMIT={limit:async()=>({success:false})};
 assert.equal((await post({...data,kind:'factory'})).status,429);
 env.ADMIN_TOKEN='';
 assert.match(await(await request('/config.js')).text(),/INTAKE_OPEN=false/);
});

test('one-time owner setup enables intake; replay is rejected and both lead types remain private',async t=>{
 const {env,request,post,db}=setup(t);
 env.ADMIN_TOKEN='';env.INTAKE_OPEN='true';
 const bootstrap='a'.repeat(48), key='b'.repeat(64);
 const hex=bytes=>[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
 const hash=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bootstrap))));
 db.prepare('UPDATE tankbridge_settings SET bootstrap_hash=?, expires_at=? WHERE id=1').run(hash,Date.now()+60000);
 const activation=(candidate,where=origin)=>request('/api/setup',{method:'POST',headers:{Origin:where,'Content-Type':'application/json'},body:JSON.stringify({bootstrap:candidate,key})});
 assert.match(await(await request('/config.js')).text(),/INTAKE_OPEN=false/);
 assert.equal((await post({...data,kind:'factory'})).status,403);
 assert.equal((await activation('c'.repeat(48))).status,403);
 assert.equal((await activation(bootstrap,'https://other.test')).status,403);
 assert.equal((await activation(bootstrap)).status,200);
 assert.equal((await activation(bootstrap)).status,403);
 assert.match(await(await request('/config.js')).text(),/INTAKE_OPEN=true/);
 for(const kind of ['buyer','factory']) assert.equal((await post({...data,kind,quantity:2})).status,201);
 assert.equal((await request('/api/admin/leads')).status,401);
 const r=await request('/api/admin/leads',{headers:{Authorization:'Bearer '+key}});
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).leads.map(x=>x.kind).sort(),['buyer','factory']);
});
