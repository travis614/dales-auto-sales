const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const code=fs.readFileSync('staff/policy-library.js','utf8');
function harness(seen=false){
 const body=Buffer.from('%PDF-test');
 const doc={code:1,title:'Fastener & torque',category:'Shop repair & safety',version:'1.0',effective_date:'2027-01-01',file_name:'test.pdf',size_bytes:body.length,digest_sha256:createHash('sha256').update(body).digest('hex')};
 const calls=[];let resultSeen=seen;let revoke=0;
 const ctx=vm.createContext({identity:{id:'employee1'},authMode:'app',view:'policies',app:{addEventListener(){}},window:{addEventListener(){}},header:()=>'',render(){},$:()=>({focus(){},scrollIntoView(){}}),esc:v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),crypto:webcrypto,Uint8Array,Blob,atob,URL:{createObjectURL:()=> 'blob:verified',revokeObjectURL(){revoke++}},sb:{from(table){
  const chain={select(cols){calls.push({table,cols});return chain},eq(){return chain},single:async()=>({data:{edition:'2027-01-01',heading:'Welcome',body:'Team,\n\nThank you! <script>'}}),maybeSingle:async()=>({data:resultSeen?{edition:'2027-01-01'}:null}),order:async()=>({data:[doc]}),insert:async row=>{calls.push({insert:row});resultSeen=true;return {error:null}}};return chain;
 },rpc:async(name,args)=>{calls.push({name,args});return {data:body.toString('base64')}}}});
 vm.runInContext(code,ctx);
 return {run:s=>vm.runInContext(s,ctx),calls,revoke:()=>revoke,ctx};
}
test('first visit shows letter first, safely escaped; continuation stored by employee and edition',async()=>{
 const h=harness();await h.run('policyLoad()');assert.match(h.run('policyPage()'),/Thank you! &lt;script&gt;/);assert.doesNotMatch(h.run('policyPage()'),/View PDF/);
 await h.run('policyContinue()');assert.equal(h.calls.find(x=>x.insert).insert.user_id,'employee1');assert.equal(h.calls.find(x=>x.insert).insert.edition,'2027-01-01');assert.match(h.run('policyPage()'),/Fastener &amp; torque/);
 await h.run('policyLoad()');assert.doesNotMatch(h.run('policyPage()'),/Thank you!/);
});
test('returning employee can search; PDF is only fetched on request and verified; logout clears state',async()=>{
 const h=harness(true);await h.run('policyLoad()');assert.equal(h.calls.some(x=>x.name==='dales_policy_pdf'),false);
 assert.ok(h.calls.filter(x=>x.cols).every(x=>!x.cols.includes('pdf_data')));
 h.run("policyState.query='brake'");assert.match(h.run('policyListMarkup()'),/No documents/);
 h.run("policyState.query='torque'");assert.match(h.run('policyListMarkup()'),/Fastener/);
 await h.run('policyOpen(1)');assert.equal(h.run('policyState.url'),'blob:verified');assert.match(h.run('policyPreview()'),/Open PDF \/ print/);
 h.run('policyReset()');assert.equal(h.revoke(),1);assert.equal(h.run('policyState.letter'),null);assert.equal(h.run('policyState.docs.length'),0);
});
test('route and policy RLS included; client cannot write policies',()=>{
 const sql=fs.readFileSync('database/dales_policy_library.sql','utf8');
 assert.match(sql,/enable row level security/g);
 assert.match(sql,/security invoker/);
 assert.match(sql,/user_id=\(select auth.uid\(\)\)/);
 assert.doesNotMatch(sql,/grant (?:all|insert|update|delete) on public.dales_policy_documents/i);
 assert.match(fs.readFileSync('staff/policies/index.html','utf8'),/policy-library\.js/);
 assert.match(fs.readFileSync('staff/app.js','utf8'),/endsWith\('\/policies'\)\?'policies'/);
});
