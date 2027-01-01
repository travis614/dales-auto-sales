const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=n=>fs.readFileSync(path.join(__dirname,'../staff',n),'utf8');
test('manager training flow activates, posts, reopens and reverses private test account',async()=>{
 let saved=null,serial=0,download='',pdfLines=[],inputs={};const handlers={};
 const app={innerHTML:'',addEventListener(k,v){(handlers[k]??=[]).push(v)},querySelector(sel){return inputs[sel]},querySelectorAll(){return []}};
 const context=vm.createContext({app,console,Intl,Date,structuredClone,confirm:()=>true,identity:{role:'manager'},view:'deals',invLoading:false,invDeals:[{id:'fictional',vehicle:{year:'2012',make:'Example',model:'Test',stock:'TRAIN',vin:'1HGCM82633A004352'},advertised_price:5950}],authEpoch:1,header:()=>'',invNotice:()=>'',listingTitle:v=>v.year+' '+v.make+' '+v.model,listingPrice:v=>'$'+v,esc:v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])),window:{addEventListener(){},scrollTo(){}},crypto:{randomUUID:()=> 'training-'+(++serial)},document:{createElement(){return {click(){download=this.download}}}},URL:{createObjectURL:()=> 'blob:training',revokeObjectURL(){}},Blob,setTimeout:()=>{},PDFLib:{StandardFonts:{Helvetica:'H',HelveticaBold:'HB'},rgb:()=>{},PDFDocument:{create:async()=>({embedFont:async()=>({widthOfTextAtSize:t=>t.length*5}),addPage:()=>({drawText:t=>pdfLines.push(t)}),save:async()=>Uint8Array.of(1)})}},sb:{from(){const q={mode:'get',select(){return q},eq(){return q},insert(x){q.mode='insert';q.data=x;return q},update(x){q.mode='update';q.data=x;return q},async maybeSingle(){if(q.mode==='get')return {data:saved?structuredClone(saved):null};saved={payload:structuredClone(q.data.payload),revision:q.data.revision||1};return {data:{revision:saved.revision}}}};return q}}});
 for(const f of ['deal-calculations.js','bhph-plan.js','bhph-workflow.js','deal-manager.js'])vm.runInContext(src(f),context);
 const run=s=>vm.runInContext(s,context);run("function render(){app.innerHTML=dealsPage()} dealDate=()=> '2027-01-01';render()");
 await run('dealOpen("fictional")');
 run("dealSet('owner.name','Fictional Customer');dealSet('financing','in-house');dealSet('fuel','gas');dealSet('mpg',22);dealSet('mpgVerified',true);dealSet('registration','title-only');dealSet('titleOrigin','oregon');dealSet('reconstructed','false');dealSet('apr','12');dealSet('count','24');dealSet('firstDue','2027-02-01');render()");
 assert.match(app.innerHTML,/Activate test account/);assert.match(app.innerHTML,/Regular payment/);
 const click=async(action,id)=>{const e={target:{closest:s=>s==='[data-bhph-action]'?{dataset:{bhphAction:action,paymentId:id}}:null}};for(const fn of handlers.click)await fn(e)};
 await click('activate');assert.ok(saved.payload.bhphTestAccount);assert.match(app.innerHTML,/Training account — current/);
 inputs={'#bhph-asof':{value:'2027-02-01'},'#bhph-pay-date':{value:'2027-02-01'},'#bhph-pay-amount':{value:'100.00'},'#bhph-pay-method':{value:'terminal'},'#bhph-pay-reference':{value:'TRAIN-001'}};
 await click('post');assert.equal(saved.payload.bhphTestAccount.events[0].method,'terminal');assert.match(app.innerHTML,/Test receipt/);
 await click('receipt','training-1');assert.equal(download,'Dales-TEST-Receipt.pdf');assert.ok(pdfLines.some(x=>x.includes('TRAINING ONLY')));
 await run('dealReset();dealOpen("fictional")');assert.match(app.innerHTML,/TRAIN-001/);
 await click('statement');assert.equal(download,'Dales-TEST-Statement.pdf');
 await click('reverse');assert.equal(saved.payload.bhphTestAccount.events.length,2);assert.match(app.innerHTML,/reversed/);
 inputs={'#bhph-cancel-date':{value:'2027-02-02'},'#bhph-cancel-reason':{value:'Engine failure; training'},'#bhph-cancel-disposition':{value:'yard'},'#bhph-refund-status':{value:'recorded'},'#bhph-refund-amount':{value:'100.00'},'#bhph-refund-method':{value:'cash'}};
 await click('reverse-deal');assert.equal(saved.payload.trainingReversal.disposition,'yard');assert.equal(saved.payload.trainingReversal.refundCents,10000);assert.equal(saved.payload.bhphTestAccount.events.at(-1).type,'cancellation');assert.match(app.innerHTML,/Training deal canceled/);assert.doesNotMatch(app.innerHTML,/Post test payment/);
 await click('cancellation-document');assert.equal(download,'Dales-TEST-Cancellation.pdf');
 await run('dealReset();dealOpen("fictional")');assert.match(app.innerHTML,/Send to yard/);assert.match(app.innerHTML,/Training deal canceled/);
 await assert.rejects(run('dealDownload("po")'),/training deal is canceled/);

 run("identity={role:'technician'};render()");assert.doesNotMatch(app.innerHTML,/Test payment history/);
});
