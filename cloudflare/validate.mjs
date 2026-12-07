function clean(obj,key,max,required=false) {
  const raw = obj[key] ?? '';
  if (typeof raw !== 'string') throw Error('Check ' + key + '.');
  const val = raw.trim();
  if (val.length > max || (required && !val)) throw Error('Check ' + key + '.');
  return val;
}
export function validate(obj) {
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
  return [globalThis.crypto.randomUUID(),kind,clean(obj,'name',100,true),clean(obj,'company',150,true),phone,email,clean(obj,'city',120,true),clean(obj,'specs',200,true),quantity,kind==='buyer'?needed:'',clean(obj,'notes',1200),new Date().toISOString()];
}
