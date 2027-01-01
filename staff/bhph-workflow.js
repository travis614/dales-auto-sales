/* BHPH training mode. All receipts, account balances and postings are simulations.
   No processor, card data or customer communications. */
const bhphMoney=c=>dealMoney(c/100);
const bhphMethod=m=>m==='terminal'?'External terminal':'Cash';
function bhphTerms(d,principal){
 const b=d.bhphDraft||{};
 return {principal,annualRate:d.apr,contractDate:d.date,firstDue:d.firstDue,count:d.count,cadence:d.cadence,monthMode:b.monthMode||'anchor',semiDay1:b.semiDay1??'1',semiDay2:b.semiDay2??'15'};
}
function bhphSchedule(p){
 return '<details class="bhph-schedule"><summary>View full projected schedule ('+p.rows.length+' installments)</summary><div class="tablewrap bhph-scroll"><table class="bhph-table"><thead><tr><th>#</th><th>Due</th><th>Payment</th><th>Principal</th><th>Interest</th><th>Remaining</th></tr></thead><tbody>'+p.rows.map(r=>'<tr><td>'+r.installment+'</td><td>'+esc(r.due)+'</td><td>'+dealMoney(r.payment)+'</td><td>'+dealMoney(r.principal)+'</td><td>'+dealMoney(r.interest)+'</td><td>'+dealMoney(r.balance)+'</td></tr>').join('')+'</tbody></table></div></details>';
}
function bhphStat(label,value){return '<div class="bhph-stat"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>'}
function bhphPreview(){
 try{
  const {totals,payment:p}=dealResults();
  if(!p?.rows?.[0]?.due)throw Error('Complete the financing details to calculate the schedule.');
  return '<div class="grid two">'+bhphStat('Amount financed',dealMoney(totals.amountDue))+bhphStat('Regular payment',dealMoney(p.regularPayment))+bhphStat('Final payment',dealMoney(p.finalPayment))+bhphStat('Projected interest',dealMoney(p.estimatedFinanceCharge))+bhphStat('Total scheduled payments',dealMoney(p.totalPayments))+bhphStat('Final due date',p.rows.at(-1).due)+'</div>'+bhphSchedule(p);
 }catch(e){return '<p class="muted">'+esc(e.message)+'</p>'}
}
function bhphAsOf(a){return [dealDate(),a.terms.contractDate,a.events.at(-1)?.date||''].sort().at(-1)}
function bhphAccountView(a,asOf){
 try{
  const p=DalesBHPHPlan.project(a.terms),l=DalesBHPHPlan.ledger(a,asOf),disabled=dealBusy?' disabled':'';
  const history=l.entries.length?'<div class="tablewrap bhph-scroll"><table class="bhph-table"><thead><tr><th>Date</th><th>Method / action</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Receipt</th></tr></thead><tbody>'+l.entries.map(e=>'<tr><td>'+esc(e.date)+'</td><td>'+esc(e.type==='reversal'?'Reversal':bhphMethod(e.method)+(e.voided?' — reversed':'')+(e.reference?' · '+e.reference:''))+'</td><td>'+(e.type==='payment'?bhphMoney(e.amountCents):'—')+'</td><td>'+(e.voided||e.type==='reversal'?'—':bhphMoney(e.interestCents))+'</td><td>'+(e.voided||e.type==='reversal'?'—':bhphMoney(e.principalCents))+'</td><td>'+(e.type==='payment'&&!e.voided?'<button data-bhph-action="receipt" data-payment-id="'+esc(e.id)+'"'+disabled+'>Test receipt</button>':'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">No test payments posted.</p>';
  const minDate=[a.terms.contractDate,a.events.at(-1)?.date||''].sort().at(-1);
  const postingDate=[asOf,minDate].sort().at(-1);
  return '<div class="inline between"><h3>Training account — '+(l.payoffCents===0?'paid off':l.pastDueCents>0?'past due':l.dueNowCents>0?'payment due':'current')+'</h3><label class="field"><span>View balances as of</span><input type="date" id="bhph-asof" min="'+esc(a.terms.contractDate)+'" value="'+esc(asOf)+'"'+disabled+'></label></div>'+
  '<p class="muted">Account terms: '+esc(a.terms.annualRate)+'% annual interest · '+esc(a.terms.count)+' '+esc(a.terms.cadence)+' payments · first due '+esc(a.terms.firstDue)+'. Rate and terms here are fixed from activation; edit the draft and restart the training account to change them.</p>'+
  '<div class="grid two">'+bhphStat('Original principal',bhphMoney(p.principalCents))+bhphStat('Remaining principal',bhphMoney(l.principalCents))+bhphStat('Accrued unpaid interest',bhphMoney(l.interestCents))+bhphStat('Simulated payoff',bhphMoney(l.payoffCents))+bhphStat('Total payments received',bhphMoney(l.paidCents))+bhphStat('Due through '+asOf,bhphMoney(l.dueNowCents))+bhphStat('Past due',bhphMoney(l.pastDueCents))+bhphStat('Next scheduled payment',l.nextDue?bhphMoney(l.nextDue.amountCents)+' · '+l.nextDue.date:l.payoffCents?'Residual balance — view payoff':'None')+'</div>'+
  '<h3>Record a test payment</h3><p class="muted">Enter a payment already received in cash or on the separate terminal. Do not enter card numbers or bank information.</p><div class="grid two"><label class="field"><span>Payment date</span><input type="date" id="bhph-pay-date" min="'+esc(minDate)+'" value="'+esc(postingDate)+'"'+disabled+'></label><label class="field"><span>Amount ($)</span><input type="number" min="0.01" step="0.01" id="bhph-pay-amount" placeholder="0.00"'+disabled+'></label><label class="field"><span>Payment method</span><select id="bhph-pay-method"'+disabled+'><option value="cash">Cash</option><option value="terminal">External terminal</option></select></label><label class="field"><span>Receipt reference (optional)</span><input id="bhph-pay-reference" maxlength="40" autocomplete="off"'+disabled+'></label></div><div class="inline"><button class="primary" data-bhph-action="post"'+(dealBusy||!l.payoffCents?' disabled':'')+'>Post test payment</button><button data-bhph-action="fill-payoff"'+disabled+'>Use test payoff amount</button><button data-bhph-action="statement"'+disabled+'>Test statement PDF</button><button data-bhph-action="reverse"'+disabled+'>Reverse last test payment</button></div>'+
  '<h3>Test payment history</h3>'+history+bhphSchedule(p)+'<div class="inline"><button data-bhph-action="restart"'+disabled+'>Restart training account from draft</button></div>';
 }catch(e){return '<p class="info alert" role="status">'+esc(e.message)+'</p><button data-bhph-action="restart">Restart training account from draft</button>'}
}
function dealBHPHSection(){
 if(dealPayload.financing!=='in-house'&&!dealPayload.bhphTestAccount)return '';
 const cadence=dealPayload.cadence,days=Array.from({length:28},(_,i)=>[String(i+1),String(i+1)]),a=dealPayload.bhphTestAccount;
 return '<section class="card"><h2>Buy Here, Pay Here</h2><p class="info"><strong>TRAINING MODE — fictional accounts only.</strong> Payment entries and documents are simulations, not a live loan or an executed contract. No payments are processed.</p>'+
 (dealPayload.financing==='in-house'?'<h3>Draft financing estimate</h3><div class="grid two">'+(cadence==='monthly'?dealField('Monthly due date rule','bhphDraft.monthMode','text',[['anchor','Same calendar day'],['end','Last day of month']]):cadence==='semimonthly'?dealField('First day of each month','bhphDraft.semiDay1','text',days)+dealField('Second day of each month','bhphDraft.semiDay2','text',[...days,['end','Last day of month']]):'')+'</div><p class="muted">Daily simple interest (actual days / 365), calculated on remaining principal. No late charges or other servicing fees are calculated. This is a training estimate, not the legal APR or signed contract.</p><div id="bhph-preview">'+bhphPreview()+'</div>':'')+
 (a?'<div id="bhph-account">'+bhphAccountView(a,bhphAsOf(a))+'</div>':'<div class="inline"><button class="primary" data-bhph-action="activate"'+(dealBusy?' disabled':'')+'>Activate test account</button></div>')+'</section>';
}
function dealBHPHRefresh(){
 const el=document.getElementById('bhph-preview');if(!el)return;
 const open=!!el.querySelector('details[open]');el.innerHTML=bhphPreview();if(open&&el.querySelector('details'))el.querySelector('details').open=true;
}
function bhphInput(id){return app.querySelector('#'+id)?.value||''}
function bhphEventId(){return crypto.randomUUID()}
async function bhphPDF(title,lines,file){
 const epoch=authEpoch;
 const pdf=await PDFLib.PDFDocument.create(),font=await pdf.embedFont(PDFLib.StandardFonts.Helvetica),bold=await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
 const safe=s=>String(s??'').replace(/[^\x20-\x7e]/g,'?');
 let page,y;
 const newPage=()=>{page=pdf.addPage([612,792]);page.drawText('DALES AUTO SALES LLC',{x:40,y:750,size:17,font:bold});page.drawText('TRAINING ONLY - NOT A REAL FINANCIAL RECORD',{x:40,y:724,size:12,font:bold,color:PDFLib.rgb(.72,.10,.10)});page.drawText(title,{x:40,y:698,size:14,font:bold});y=671};
 newPage();for(const line of lines){let chunk='';const draw=()=>{if(y<45)newPage();page.drawText(chunk,{x:40,y,size:10,font});y-=17;chunk=''};for(const ch of safe(line)){if(chunk&&font.widthOfTextAtSize(chunk+ch,10)>532)draw();chunk+=ch}draw()}
 const bytes=await pdf.save();if(epoch!==authEpoch||identity?.role!=='manager')return;const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const link=document.createElement('a');link.href=url;link.download=file;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function bhphDocument(action,a,asOf,id){
 const l=DalesBHPHPlan.ledger(a,asOf),p=DalesBHPHPlan.project(a.terms);
 const lines=['Stock: '+(dealPayload.vehicle?.stock||'Training vehicle'),'Training customer: '+(dealPayload.owner?.name||'Training customer'),'As of: '+asOf,''];
 if(action==='receipt'){
  const e=l.entries.find(e=>e.type==='payment'&&!e.voided&&e.id===id);
  if(!e)throw Error('Receipt not available for this test payment.');
  lines.push('Payment date: '+e.date,'Test transaction: '+e.id,'Method: '+bhphMethod(e.method),'Receipt reference: '+(e.reference||'None'),'Amount: '+bhphMoney(e.amountCents),'Interest: '+bhphMoney(e.interestCents),'Principal: '+bhphMoney(e.principalCents),'Remaining principal after payment: '+bhphMoney(e.remainingPrincipalCents),'','Simulation only. Not proof of payment.');
 }else{
  lines.push('Original principal: '+bhphMoney(p.principalCents),'Annual interest rate: '+a.terms.annualRate+'%','Projected payment: '+dealMoney(p.regularPayment),'Total simulated payments: '+bhphMoney(l.paidCents),'Remaining principal: '+bhphMoney(l.principalCents),'Accrued interest: '+bhphMoney(l.interestCents),'Due through date: '+bhphMoney(l.dueNowCents),'Past due: '+bhphMoney(l.pastDueCents),'Simulated payoff: '+bhphMoney(l.payoffCents),'','Transaction history:');
  for(const e of l.entries)lines.push(e.date+' | '+(e.type==='reversal'?'Reversal '+e.target:bhphMethod(e.method)+' '+bhphMoney(e.amountCents)+(e.voided?' (reversed)':' | Interest '+bhphMoney(e.interestCents)+' | Principal '+bhphMoney(e.principalCents))));
 }
 await bhphPDF(action==='receipt'?'Test payment receipt':'Test account statement',lines,action==='receipt'?'Dales-TEST-Receipt.pdf':'Dales-TEST-Statement.pdf');
}
app.addEventListener('change',e=>{
 if(view!=='deals'||identity?.role!=='manager'||dealBusy||e.target.id!=='bhph-asof'||!dealPayload?.bhphTestAccount)return;
 const target=document.getElementById('bhph-account'),a=dealPayload.bhphTestAccount;const d=e.target.value>=a.terms.contractDate?e.target.value:bhphAsOf(a);if(target)target.innerHTML=bhphAccountView(a,d);
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-bhph-action]');if(!b||view!=='deals'||identity?.role!=='manager'||dealBusy||!dealPayload)return;
 const action=b.dataset.bhphAction,a=dealPayload.bhphTestAccount,epoch=authEpoch,original=a,wasDirty=dealDirty;
 let updated,asOf=bhphInput('bhph-asof')||(a?bhphAsOf(a):dealDate());
 try{
  if(action==='fill-payoff'&&a){
   const l=DalesBHPHPlan.ledger(a,bhphInput('bhph-pay-date')),input=app.querySelector('#bhph-pay-amount');
   if(input)input.value=(l.payoffCents/100).toFixed(2);return;
  }
  if(action==='receipt'||action==='statement'){if(a)await bhphDocument(action,a,asOf,b.dataset.paymentId);return}
  if(action==='activate'||action==='restart'){
   if(dealPayload.financing!=='in-house')throw Error('Select in-house financing to activate an account.');
   const {totals}=dealResults();
   if(!confirm(action==='restart'?'Discard this simulated account and all its test payments, then restart from the current draft?':'Activate this FICTIONAL training account? No live loan or real money will be created.'))return;
   updated=DalesBHPHPlan.createAccount(bhphTerms(dealPayload,totals.amountDue));
  }else if(action==='post'&&a){
   const date=bhphInput('bhph-pay-date'),amount=bhphInput('bhph-pay-amount'),method=bhphInput('bhph-pay-method'),reference=bhphInput('bhph-pay-reference');
   updated=DalesBHPHPlan.postPayment(a,{id:bhphEventId(),date,amount,method,reference});
   if(!confirm('Post simulated '+bhphMethod(method).toLowerCase()+' payment of '+dealMoney(Number(amount))+'?'))return;
  }else if(action==='reverse'&&a){
   if(!confirm('Reverse the most recent unreversed TEST payment?'))return;
   updated=DalesBHPHPlan.reversePayment(a,{id:bhphEventId(),date:[dealDate(),a.events.at(-1)?.date||'',a.terms.contractDate].sort().at(-1)});
  }else return;
  dealPayload.bhphTestAccount=updated;dealDirty=true;dealBusy=true;dealError=false;dealMessage='';render();
  await dealSave();if(epoch===authEpoch)dealMessage=action==='post'?'Test payment recorded. Print its test receipt below.':action==='reverse'?'Test payment reversed.':'Training account activated.';
 }catch(err){
  if(epoch===authEpoch&&dealPayload){if(updated){if(original)dealPayload.bhphTestAccount=original;else delete dealPayload.bhphTestAccount;dealDirty=wasDirty}dealError=true;dealMessage=err.message||'Training account operation failed.'}
 }finally{if(epoch===authEpoch){dealBusy=false;if(action!=='fill-payoff'||dealError)render()}}
});
