/* BHPH training mode. All receipts, account balances and postings are simulations.
   No processor, card data or customer communications. */
const bhphMoney=c=>dealMoney(c/100);
const bhphMethod=m=>m==='terminal'?'External terminal':'Cash';
function bhphTerms(d,principal){
 const b=d.bhphDraft||{};
 return {principal,annualRate:d.apr,contractDate:d.date,firstDue:d.firstDue,paymentAmount:b.paymentAmount??'',cadence:d.cadence,monthMode:b.monthMode||'anchor',semiDay1:b.semiDay1??'1',semiDay2:b.semiDay2??'15'};
}
function bhphSchedule(p){
 return '<details class="bhph-schedule"><summary>View full projected schedule ('+p.rows.length+' installments)</summary><div class="tablewrap bhph-scroll"><table class="bhph-table"><thead><tr><th>#</th><th>Due</th><th>Payment</th><th>Principal</th><th>Interest</th><th>Remaining</th></tr></thead><tbody>'+p.rows.map(r=>'<tr><td>'+r.installment+'</td><td>'+esc(r.due)+'</td><td>'+dealMoney(r.payment)+'</td><td>'+dealMoney(r.principal)+'</td><td>'+dealMoney(r.interest)+'</td><td>'+dealMoney(r.balance)+'</td></tr>').join('')+'</tbody></table></div></details>';
}
function bhphStat(label,value){return '<div class="bhph-stat"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>'}
function bhphCalculatedCount(){try{return String(dealResults().payment?.rows?.length??'')}catch(e){return ''}}
function bhphPreview(){
 try{
  const {totals,payment:p}=dealResults();
  if(!p?.rows?.[0]?.due)throw Error('Complete the financing details to calculate the schedule.');
  return '<div class="grid two">'+bhphStat('Amount financed',dealMoney(totals.amountDue))+bhphStat('Agreed payment amount',dealMoney(p.regularPayment))+bhphStat('Number of installments',String(p.rows.length))+bhphStat('Final payment',dealMoney(p.finalPayment))+bhphStat('Projected interest',dealMoney(p.estimatedFinanceCharge))+bhphStat('Total scheduled payments',dealMoney(p.totalPayments))+bhphStat('Final due date',p.rows.at(-1).due)+'</div>'+bhphSchedule(p);
 }catch(e){return '<p class="muted">'+esc(e.message)+'</p>'}
}
function bhphAsOf(a){return [dealDate(),a.terms.contractDate,a.events.at(-1)?.date||''].sort().at(-1)}
function bhphAccountView(a,asOf){
 try{
  const p=DalesBHPHPlan.project(a.terms),l=DalesBHPHPlan.ledger(a,asOf),closed=a.events.some(e=>e.type==='cancellation'),disabled=dealBusy?' disabled':'';
  const history=l.entries.length?'<div class="tablewrap bhph-scroll"><table class="bhph-table"><thead><tr><th>Date</th><th>Method / action</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Recorded by</th><th>Receipt</th></tr></thead><tbody>'+l.entries.map(e=>'<tr><td>'+esc(e.date)+'</td><td>'+esc(e.type==='cancellation'?'Deal canceled: '+e.reason:e.type==='reversal'?'Reversal':bhphMethod(e.method)+(e.voided?' — reversed':'')+(e.reference?' · '+e.reference:''))+'</td><td>'+(e.type==='payment'?bhphMoney(e.amountCents):'—')+'</td><td>'+(e.voided||e.type!=='payment'?'—':bhphMoney(e.interestCents))+'</td><td>'+(e.voided||e.type!=='payment'?'—':bhphMoney(e.principalCents))+'</td><td>'+esc(bhphRecordedBy(e))+(bhphRecordedAt(e)?' · '+esc(bhphRecordedAt(e)):'')+'</td><td>'+(e.type==='payment'&&!e.voided?'<button data-bhph-action="receipt" data-payment-id="'+esc(e.id)+'"'+disabled+'>View / print receipt</button>':'—')+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">No payments posted.</p>';
  const minDate=[a.terms.contractDate,a.events.at(-1)?.date||''].sort().at(-1);
  const postingDate=[asOf,minDate].sort().at(-1);
  return '<div class="inline between"><h3>Account — '+(closed?'canceled':l.payoffCents===0?'paid off':l.pastDueCents>0?'past due':l.dueNowCents>0?'payment due':'current')+'</h3><label class="field"><span>View balances as of</span><input type="date" id="bhph-asof" min="'+esc(a.terms.contractDate)+'" value="'+esc(asOf)+'"'+disabled+'></label></div>'+
  '<p class="muted">Account terms: '+esc(a.terms.annualRate)+'% annual interest · '+esc(p.rows.length)+' '+esc(a.terms.cadence)+' payments · first due '+esc(a.terms.firstDue)+'. Rate and terms here are fixed from activation; edit the draft and restart the account to change them.</p>'+
  '<div class="grid two">'+bhphStat('Original principal',bhphMoney(p.principalCents))+bhphStat('Remaining principal',bhphMoney(l.principalCents))+bhphStat('Accrued unpaid interest',bhphMoney(l.interestCents))+bhphStat('Payoff amount',bhphMoney(l.payoffCents))+bhphStat('Total payments received',bhphMoney(l.paidCents))+bhphStat('Due through '+asOf,bhphMoney(l.dueNowCents))+bhphStat('Past due',bhphMoney(l.pastDueCents))+bhphStat('Next scheduled payment',l.nextDue?bhphMoney(l.nextDue.amountCents)+' · '+l.nextDue.date:l.payoffCents?'Residual balance — view payoff':'None')+'</div>'+
  (closed?'<p class="info">Deal canceled. Payment posting is disabled; prior payments and history are retained.</p>'+(l.cancellation?'<div class="grid two">'+bhphStat('Principal canceled',bhphMoney(l.canceledPrincipalCents))+bhphStat('Interest canceled',bhphMoney(l.canceledInterestCents))+'</div>':'')+'<button data-bhph-action="statement"'+disabled+'>View / print statement</button>':'<h3>Record a payment</h3><p class="muted">Enter a payment already received in cash or on the separate terminal. Do not enter card numbers or bank information.</p><div class="grid two"><label class="field"><span>Payment date</span><input type="date" id="bhph-pay-date" min="'+esc(minDate)+'" value="'+esc(postingDate)+'"'+disabled+'></label><label class="field"><span>Amount ($)</span><input type="number" min="0.01" step="0.01" id="bhph-pay-amount" placeholder="0.00"'+disabled+'></label><label class="field"><span>Payment method</span><select id="bhph-pay-method"'+disabled+'><option value="cash">Cash</option><option value="terminal">External terminal</option></select></label><label class="field"><span>Receipt reference (optional)</span><input id="bhph-pay-reference" maxlength="40" autocomplete="off"'+disabled+'></label></div><div class="inline"><button class="primary" data-bhph-action="post"'+(dealBusy||!l.payoffCents?' disabled':'')+'>Post payment</button><button data-bhph-action="fill-payoff"'+disabled+'>Use payoff amount</button><button data-bhph-action="statement"'+disabled+'>View / print statement</button>'+(identity?.role==='manager'?'<button data-bhph-action="reverse"'+disabled+'>Reverse last payment</button>':'')+'</div>')+
  '<h3>Payment history</h3>'+history+bhphSchedule(p)+(closed||identity?.role!=='manager'?'':'<div class="inline"><button data-bhph-action="restart"'+disabled+'>Restart account from draft</button></div>');
 }catch(e){return '<p class="info alert" role="status">'+esc(e.message)+'</p><button data-bhph-action="restart">Restart account from draft</button>'}
}
function dealBHPHSection(){
 if(dealPayload.financing!=='in-house'&&!dealPayload.bhphTestAccount)return '';
 const cadence=dealPayload.cadence,days=Array.from({length:28},(_,i)=>[String(i+1),String(i+1)]),a=dealPayload.bhphTestAccount;
 return '<section class="card"><h2>Buy Here, Pay Here</h2><p class="info">Record payments already received. No payments are processed through the portal.</p>'+
 (dealPayload.financing==='in-house'?'<h3>Draft financing estimate</h3><div class="grid two">'+(cadence==='monthly'?dealField('Monthly due date rule','bhphDraft.monthMode','text',[['anchor','Same calendar day'],['end','Last day of month']]):cadence==='semimonthly'?dealField('First day of each month','bhphDraft.semiDay1','text',days)+dealField('Second day of each month','bhphDraft.semiDay2','text',[...days,['end','Last day of month']]):'')+'</div><p class="muted">Daily simple interest (actual days / 365), calculated on remaining principal. No late charges or other servicing fees are calculated. Estimates are subject to the verified APR and signed contract.</p><div id="bhph-preview">'+bhphPreview()+'</div>':'')+
 (a?'<div id="bhph-account">'+bhphAccountView(a,bhphAsOf(a))+'</div>':'<div class="inline"><button class="primary" data-bhph-action="activate"'+(dealBusy||dealPayload.trainingReversal?' disabled':'')+'>Activate account</button></div>')+'</section>';
}
function bhphDisposition(v){return ({reconditioning:'Return to reconditioning / inventory review',yard:'Send to yard / dismantling review',wholesale:'Wholesale review',scrap:'Scrap / recycling review',hold:'Hold for management review'})[v]||'Not selected'}
function dealTrainingDispositionSection(){
 const r=dealPayload.trainingReversal,a=dealPayload.bhphTestAccount;
 if(r)return '<section class="card"><h2>Deal canceled</h2><div class="grid two">'+bhphStat('Canceled on',r.date)+bhphStat('Vehicle disposition',bhphDisposition(r.disposition))+bhphStat('Reason',r.reason)+bhphStat('Refund reconciliation',r.refundStatus==='recorded'?bhphMoney(r.refundCents)+' · '+bhphMethod(r.refundMethod):r.refundStatus==='none'?'No refund recorded as required':'Pending manual review')+'</div><p class="info">The sale is canceled. This does not automatically return the vehicle to public inventory, send it to the yard, refund money or change official title records.</p><button data-bhph-action="cancellation-document">View / print cancellation</button></section>';
 const min=[dealPayload.date||dealDate(),a?.events?.at(-1)?.date||''].sort().at(-1),date=[dealDate(),min].sort().at(-1),disabled=dealBusy?' disabled':'';
 if(identity?.role!=='manager')return '';
 return '<section class="card"><details><summary><strong>Reverse deal / vehicle disposition</strong></summary><p class="muted">Cancels the sale in the portal, stops account billing, and retains payment history. No automatic refund, trade-in return, inventory publication or yard movement is performed.</p><div class="grid two"><label class="field"><span>Cancellation date</span><input id="bhph-cancel-date" type="date" min="'+esc(min)+'" value="'+esc(date)+'"'+disabled+'></label><label class="field"><span>Vehicle disposition</span><select id="bhph-cancel-disposition"'+disabled+'><option value="">Select destination</option>'+DalesBHPHPlan.destinations.map(v=>'<option value="'+v+'">'+esc(bhphDisposition(v))+'</option>').join('')+'</select></label><label class="field"><span>Reason *</span><textarea id="bhph-cancel-reason" maxlength="160" rows="2"'+disabled+'></textarea></label><label class="field"><span>Refund status</span><select id="bhph-refund-status"'+disabled+'><option value="pending">Pending manual reconciliation</option><option value="none">No refund required</option><option value="recorded">Refund already issued</option></select></label><label class="field"><span>Refund amount (if issued)</span><input id="bhph-refund-amount" type="number" min="0.01" step="0.01"'+disabled+'></label><label class="field"><span>Refund method</span><select id="bhph-refund-method"'+disabled+'><option value="cash">Cash</option><option value="terminal">External terminal</option></select></label></div><button data-bhph-action="reverse-deal"'+disabled+'>Cancel deal</button></details></section>';
}
function bhphNewCancellation(){
 const date=bhphInput('bhph-cancel-date'),reason=bhphInput('bhph-cancel-reason').trim(),disposition=bhphInput('bhph-cancel-disposition'),refundStatus=bhphInput('bhph-refund-status'),refundMethod=bhphInput('bhph-refund-method');
 if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||date<(dealPayload.date||''))throw Error('Enter a valid cancellation date on or after the sale date.');
 if(!reason||reason.length>160||!DalesBHPHPlan.destinations.includes(disposition))throw Error('Enter a cancellation reason and vehicle disposition.');
 if(!['pending','none','recorded'].includes(refundStatus))throw Error('Select a refund status.');
 if(refundStatus==='recorded'&&!['cash','terminal'].includes(refundMethod))throw Error('Select a refund method.');
 return {id:bhphEventId(),date,reason,disposition,...bhphActor(),refundStatus,refundCents:refundStatus==='recorded'?DalesBHPHPlan.cents(bhphInput('bhph-refund-amount'),'refund amount'):0,refundMethod:refundStatus==='recorded'?refundMethod:null};
}
function dealBHPHRefresh(){
 const count=document.getElementById('bhph-installment-count');if(count)count.value=bhphCalculatedCount();
 const el=document.getElementById('bhph-preview');if(!el)return;
 const open=!!el.querySelector('details[open]');el.innerHTML=bhphPreview();if(open&&el.querySelector('details'))el.querySelector('details').open=true;
}
function bhphInput(id){return app.querySelector('#'+id)?.value||''}
function bhphEventId(){return crypto.randomUUID()}
function bhphActor(){
 const recordedBy=dealSignedInRep(),recordedById=String(identity?.id||'');
 if(!recordedBy||!recordedById)throw Error('Staff identity is unavailable. Sign in again before recording a transaction.');
 return {recordedBy,recordedById,recordedAt:new Date().toISOString()};
}
const bhphRecordedBy=e=>e.recordedBy||'Not recorded (legacy)';
function bhphRecordedAt(e){if(!e.recordedAt)return '';try{return new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'short',timeStyle:'short'}).format(new Date(e.recordedAt))}catch(_){return ''}}
async function bhphDocument(action,a,asOf,id){
 const epoch=authEpoch,l=DalesBHPHPlan.ledger(a,asOf),p=DalesBHPHPlan.project(a.terms),d=structuredClone(dealPayload),logo=await dealFetchLogo();
 let bytes,file,title;
 if(action==='receipt'){
  const e=l.entries.find(e=>e.type==='payment'&&!e.voided&&e.id===id);
  if(!e)throw Error('Receipt not available for this payment.');
  bytes=await DalesDealDocuments.receipt(PDFLib,logo,d,e);file='Dales-Payment-Receipt.pdf';title='Payment receipt';
 }else{bytes=await DalesDealDocuments.statement(PDFLib,logo,d,a,l,p);file='Dales-Account-Statement.pdf';title='Account statement'}
 if(epoch===authEpoch&&dealAccess())dealShowPDF(bytes,file,title);
}
app.addEventListener('change',e=>{
 if(view!=='deals'||!dealAccess()||dealBusy||e.target.id!=='bhph-asof'||!dealPayload?.bhphTestAccount)return;
 const target=document.getElementById('bhph-account'),a=dealPayload.bhphTestAccount;const d=e.target.value>=a.terms.contractDate?e.target.value:bhphAsOf(a);if(target)target.innerHTML=bhphAccountView(a,d);
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-bhph-action]');if(!b||view!=='deals'||!dealAccess()||dealBusy||!dealPayload)return;
 if(['restart','reverse','reverse-deal'].includes(b.dataset.bhphAction)&&identity?.role!=='manager'){dealError=true;dealMessage='Manager approval required for reversals or account restarts.';render();return}
 const action=b.dataset.bhphAction,a=dealPayload.bhphTestAccount,epoch=authEpoch,original=a,oldReversal=dealPayload.trainingReversal,wasDirty=dealDirty;
 let updated,newReversal,asOf=bhphInput('bhph-asof')||(a?bhphAsOf(a):dealDate());
 try{
  if(action==='fill-payoff'&&a){
   const l=DalesBHPHPlan.ledger(a,bhphInput('bhph-pay-date')),input=app.querySelector('#bhph-pay-amount');
   if(input)input.value=(l.payoffCents/100).toFixed(2);return;
  }
  if(action==='cancellation-document'){
   if(!oldReversal)throw Error('No cancellation record.');
   const r=oldReversal;
   const bytes=await DalesDealDocuments.cancellation(PDFLib,await dealFetchLogo(),structuredClone(dealPayload),r,bhphDisposition(r.disposition));if(epoch===authEpoch&&dealAccess())dealShowPDF(bytes,'Dales-Deal-Cancellation.pdf','Deal cancellation');return;
  }
  if(action==='receipt'||action==='statement'){if(a)await bhphDocument(action,a,asOf,b.dataset.paymentId);return}
  if(action==='activate'||action==='restart'){
   if(dealPayload.trainingReversal)throw Error('The sale is canceled; open a new deal.');
   if(dealPayload.financing!=='in-house')throw Error('Select in-house financing to activate an account.');
   const {totals}=dealResults();
   if(!confirm(action==='restart'?'Discard this account and all recorded payments, then rebuild it from the current draft? This cannot be undone.':'Activate this account in the portal? No payment will be processed.'))return;
   dealApplyRepresentative(dealPayload);updated=DalesBHPHPlan.createAccount(bhphTerms(dealPayload,totals.amountDue));
  }else if(action==='reverse-deal'){
   if(oldReversal)throw Error('This deal is already canceled.');
   dealApplyRepresentative(dealPayload);newReversal=bhphNewCancellation();
   if(a)updated=DalesBHPHPlan.cancelAccount(a,newReversal);
   if(!confirm('Cancel this deal? The account will close; no vehicle movement or refund is performed automatically.'))return;
  }else if(action==='post'&&a){
   const date=bhphInput('bhph-pay-date'),amount=bhphInput('bhph-pay-amount'),method=bhphInput('bhph-pay-method'),reference=bhphInput('bhph-pay-reference');
   updated=DalesBHPHPlan.postPayment(a,{id:bhphEventId(),date,amount,method,reference,...bhphActor()});
   if(!confirm('Record '+bhphMethod(method).toLowerCase()+' payment of '+dealMoney(Number(amount))+'?'))return;
  }else if(action==='reverse'&&a){
   if(!confirm('Reverse the most recent unreversed payment?'))return;
   updated=DalesBHPHPlan.reversePayment(a,{id:bhphEventId(),date:[dealDate(),a.events.at(-1)?.date||'',a.terms.contractDate].sort().at(-1),...bhphActor()});
  }else return;
  if(updated)dealPayload.bhphTestAccount=updated;if(newReversal)dealPayload.trainingReversal=newReversal;dealDirty=true;dealBusy=true;dealError=false;dealMessage='';render();
  await dealSave();if(epoch===authEpoch)dealMessage=action==='post'?'Payment recorded. View or print its receipt below.':action==='reverse'?'Payment reversed.':action==='reverse-deal'?'Deal canceled; disposition recorded.':'Account activated.';
 }catch(err){
  if(epoch===authEpoch&&dealPayload){if(updated||newReversal){if(original)dealPayload.bhphTestAccount=original;else delete dealPayload.bhphTestAccount;if(oldReversal)dealPayload.trainingReversal=oldReversal;else delete dealPayload.trainingReversal;dealDirty=wasDirty}dealError=true;dealMessage=err.message||'Account operation failed.'}
 }finally{if(epoch===authEpoch){dealBusy=false;if(action!=='fill-payoff'||dealError)render()}}
});
