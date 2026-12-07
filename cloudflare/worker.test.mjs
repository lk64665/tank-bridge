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
 t.after(()=>db.close());
 const rate={limit:async()=>({success:true})};
 const env={
  ADMIN_TOKEN:goodKey, INTAKE_OPEN:'false', ADMIN_LIMIT:rate, ENQUIRY_LIMIT:rate,
  ASSETS:{fetch:async()=>new Response('static tankbridge')},
  DB:{prepare(sql){
    let args=[];
    const stmt=db.prepare(sql);
    const bound={bind(...vals){args=vals;return bound;},run:async()=>stmt.run(...args),first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)})};
    return bound;
  }}
 };
 const request=(path,init={})=>worker.fetch(new Request(origin+path,init),env);
 const post=(obj,headers={})=>request('/api/enquiries',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(obj)});
 return {env,request,post};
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
