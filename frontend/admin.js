const form=document.querySelector('#auth-form');
const results=document.querySelector('#results');
const status=document.querySelector('#inbox-status');
const filter=document.querySelector('#filter');
let leads=[];
function show() {
  const list=leads.filter(x=>filter.value==='all'||x.kind===filter.value);
  status.textContent=list.length ? list.length+' '+(list.length===1?'enquiry':'enquiries')+' shown (up to the latest 100).' : 'No enquiries to show.';
  results.replaceChildren(...list.map(x=>{
    const el=document.createElement('article');
    const title=document.createElement('h3');
    title.textContent=(x.kind==='buyer'?'Tank request':'Supplier enquiry')+' · '+x.company;
    el.append(title);
    for(const [label,value] of Object.entries({Reference:x.id.split('-')[0].toUpperCase(),Submitted:new Date(x.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}),Name:x.name,Phone:x.phone,Email:x.email,Location:x.city,Specifications:x.specs,Quantity:x.quantity,'Needed by':x.needed_by,Notes:x.notes})) {
      if(!value)continue;
      const p=document.createElement('p');
      const b=document.createElement('strong');
      b.textContent=label+': ';
      p.append(b,document.createTextNode(value));
      el.append(p);
    }
    return el;
  }));
}
filter.addEventListener('change',show);
form.addEventListener('submit',async e=>{
  e.preventDefault();const button=form.querySelector('button');button.disabled=true;
  leads=[];results.replaceChildren();document.querySelector('#filters').hidden=true;status.textContent='Loading…';
  try {
    if(!window.TANKBRIDGE_API)throw Error('The enquiry API is not configured yet.');
    const res=await fetch(window.TANKBRIDGE_API+'/api/admin/leads',{headers:{Authorization:'Bearer '+form.elements.token.value.trim()},signal:AbortSignal.timeout(65000)});
    const obj=await res.json();
    if(!res.ok)throw Error(obj.error||'Could not load enquiries.');
    leads=obj.leads;document.querySelector('#filters').hidden=false;show();
  } catch(err){status.textContent=err instanceof TypeError?'Could not reach the enquiry API.':err.message;}
  finally{form.reset();button.disabled=false;}
});

if(window.TANKBRIDGE_API)form.querySelector('button').disabled=false;
else status.textContent='Preview only. The enquiry inbox is not connected yet.';
