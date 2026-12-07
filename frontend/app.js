const form = document.querySelector('#lead-form');
const status = document.querySelector('#form-status');
const set = (id,value) => document.getElementById(id).textContent=value;
function sync(kind) {
  form.querySelector('[name="kind"][value="'+kind+'"]').checked=true;
  const buyer=kind==='buyer';
  for(const [id,name] of [['quantity-field','quantity'],['date-field','needed_by']]) {
    document.getElementById(id).hidden=!buyer;
    form.elements[name].disabled=!buyer;
  }
  set('company-label',buyer?'Company / project':'Factory / company');
  set('city-label',buyer?'Site city / PIN code':'Dispatch city / PIN code');
  set('specs-label',buyer?'Tank capacity / specification':'Capacities and tank types offered');
  form.elements.specs.placeholder=buyer?'e.g. 5,000 L, vertical':'e.g. Vertical tanks from 500 to 10,000 L';
  form.elements.notes.placeholder=buyer?'Site access, requested standards or anything else we should know':'Dispatch lead time, delivery coverage, certifications or volume';
}
const today=new Date();
form.elements.needed_by.min=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
document.querySelectorAll('a[data-kind]').forEach(link=>link.addEventListener('click',()=>sync(link.dataset.kind)));
form.addEventListener('change',event=>{if(event.target.name==='kind')sync(event.target.value)});
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');button.disabled=true;
  status.hidden=false;status.className='';status.textContent='Sending your enquiry…';
  try {
    if(!window.TANKBRIDGE_API || !window.TANKBRIDGE_INTAKE_OPEN)throw Error('Enquiries are not available on this deployment yet. Nothing was sent.');
    const request=Object.fromEntries(new FormData(form));
    const response=await fetch(window.TANKBRIDGE_API+'/api/enquiries',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(65000)});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Your enquiry was not sent.');
    form.reset();sync(request.kind);
    status.className='success';status.textContent='Enquiry received. Your reference is '+result.reference.split('-')[0].toUpperCase()+'.';
  } catch(error) {
    status.className='error';status.textContent=error instanceof TypeError || error.name==='TimeoutError'?'Could not reach TankBridge. Please try again shortly.':error.message;
  } finally {button.disabled=false;}
});
sync('buyer');
if (window.TANKBRIDGE_API && window.TANKBRIDGE_INTAKE_OPEN) {
  form.querySelector('button').disabled=false;
} else {
  status.hidden=false;
  status.textContent='Preview only. Enquiries are not open yet.';
}
