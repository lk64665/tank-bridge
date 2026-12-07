import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
const raw=process.env.TANKBRIDGE_API_URL||'';
let api='';
if(raw) {
  const url=new URL(raw);
  if (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) throw Error('Use HTTPS for API or HTTP only for localhost.');
  api=url.origin;
}
await mkdir('dist',{recursive:true});
for(const file of ['index.html','admin.html','style.css','app.js','admin.js','tank.svg','mark.svg']) await copyFile(file,'dist/'+file);
await writeFile('dist/config.js','window.TANKBRIDGE_API='+JSON.stringify(api)+';window.TANKBRIDGE_INTAKE_OPEN='+Boolean(api && process.env.TANKBRIDGE_INTAKE_OPEN==='true')+';\n');
