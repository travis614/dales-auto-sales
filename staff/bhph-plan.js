/* Dales BHPH training calculator. Daily simple interest, actual/365; simulated accounts only. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.DalesBHPHPlan=api;
})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const cadences=['weekly','biweekly','semimonthly','monthly'];
 const iso=d=>d.toISOString().slice(0,10);
 function date(s,label){
  if(typeof s!=='string'||!/^20\d\d-\d\d-\d\d$/.test(s))throw Error('Enter '+label+' as a valid date.');
  const d=new Date(s+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||iso(d)!==s)throw Error('Enter '+label+' as a valid date.');
  return d;
 }
 function int(v,lo,hi,label){
  if(!/^\d+$/.test(String(v??''))||!Number.isSafeInteger(Number(v))||Number(v)<lo||Number(v)>hi)throw Error('Enter '+label+' from '+lo+' to '+hi+'.');
  return Number(v);
 }
 function cents(v,label){
  if(!/^(?:\d{1,7})(?:\.\d{1,2})?$/.test(String(v??'').trim()))throw Error('Enter '+label+' in dollars and cents.');
  const [d,c='']=String(v).trim().split('.');
  const n=Number(d)*100+Number(c.padEnd(2,'0'));
  if(!Number.isSafeInteger(n)||n<=0||n>100000000)throw Error(label+' must be positive and within the supported range.');
  return n;
 }
 const endOfMonth=(y,m)=>new Date(Date.UTC(y,m+1,0)).getUTCDate();
 const dayInMonth=(y,m,day)=>new Date(Date.UTC(y,m,day==='end'?endOfMonth(y,m):Math.min(Number(day),endOfMonth(y,m))));
 function dueDates(o){
  const first=date(o.firstDue,'first installment date'), contract=date(o.contractDate,'contract date');
  if(first<=contract)throw Error('First installment must follow the contract date.');
  const count=int(o.count,1,520,'number of installments');
  if(!cadences.includes(o.cadence))throw Error('Select a payment frequency.');
  const y=first.getUTCFullYear(),m=first.getUTCMonth(),anchor=first.getUTCDate();
  let dates=[];
  if(o.cadence==='weekly'||o.cadence==='biweekly'){
   const days=o.cadence==='weekly'?7:14;
   dates=Array.from({length:count},(_,i)=>new Date(first.getTime()+i*days*86400000));
  }else if(o.cadence==='monthly'){
   const mode=o.monthMode||'anchor',day=mode==='end'?'end':anchor;
   if(mode!=='anchor'&&mode!=='end')throw Error('Confirm the monthly date rule.');
   if(day==='end'&&anchor!==endOfMonth(y,m))throw Error('First installment must be the last day of its month.');
   dates=Array.from({length:count},(_,i)=>{const month=new Date(Date.UTC(y,m+i,1));return dayInMonth(month.getUTCFullYear(),month.getUTCMonth(),day)});
  }else{
   const day1=int(o.semiDay1,1,28,'first semimonthly day');
   const day2=o.semiDay2==='end'?'end':int(o.semiDay2,1,28,'second semimonthly day');
   if(day2!=='end'&&day2<=day1)throw Error('Second semimonthly day must follow the first.');
   const firstCandidates=[dayInMonth(y,m,day1),dayInMonth(y,m,day2)];
   if(!firstCandidates.some(d=>iso(d)===iso(first)))throw Error('First installment must match one of the two semimonthly dates.');
   for(let i=0;dates.length<count&&i<=count;i++){
    const mm=new Date(Date.UTC(y,m+i,1));
    for(const day of [day1,day2]){
     const d=dayInMonth(mm.getUTCFullYear(),mm.getUTCMonth(),day);
     if(d>=first&&dates.length<count)dates.push(d);
    }
   }
  }
  if(dates.length!==count||dates.some((d,i)=>i>0&&d<=dates[i-1]))throw Error('Schedule dates are not strictly increasing.');
  return dates.map(iso);
 }
 const dayDistance=(a,b)=>(date(b,'date')-date(a,'date'))/86400000;
 const dollars=c=>c/100;
 function rate(v){
  const s=String(v??'').trim();
  if(!/^\d{1,3}(?:\.\d{1,2})?$/.test(s)||Number(s)>100)throw Error('Enter a valid annual interest rate from 0 to 100 percent (up to two decimal places).');
  return Math.round(Number(s)*100);
 }
 function interest(principal,bps,days){
  if(!Number.isSafeInteger(principal)||principal<0||!Number.isSafeInteger(bps)||bps<0||!Number.isSafeInteger(days)||days<0)throw Error('Invalid accrual dates or balance.');
  const denominator=3650000n;
  return Number((BigInt(principal)*BigInt(bps)*BigInt(days)+denominator/2n)/denominator);
 }
 function project(o){
  const byPayment=Object.prototype.hasOwnProperty.call(o,'paymentAmount');
  const principal=cents(o.principal,'amount financed'),bps=rate(o.annualRate);
  // New drafts specify a desired payment. Old activated accounts retain fixed-count terms.
  const dates=dueDates(byPayment?{...o,count:520}:o);
  let regular,previous=o.contractDate;
  if(byPayment){
   if(o.paymentAmount===''||o.paymentAmount==null)throw Error('Enter the agreed payment amount.');
   regular=cents(o.paymentAmount,'agreed payment amount');
  }else{
   let factor=1,pv=0;
   for(const due of dates){factor*=1+bps/10000*dayDistance(previous,due)/365;pv+=1/factor;previous=due}
   regular=Math.round(principal/pv);
   if(!Number.isSafeInteger(regular)||regular<=0)throw Error('Payment is too small. Reduce the number of installments.');
  }
  let remaining=principal,total=0,finance=0;previous=o.contractDate;
  const rows=[];
  for(let i=0;i<dates.length;i++){
   const due=dates[i],days=dayDistance(previous,due),charge=interest(remaining,bps,days),outstanding=remaining+charge;
   const amount=byPayment?Math.min(regular,outstanding):i===dates.length-1?outstanding:regular;
   if(byPayment&&amount<=charge)throw Error('Payment does not cover the accrued interest and reduce principal. Enter a higher payment amount.');
   if(!byPayment&&i<dates.length-1&&(amount<=charge||amount>=outstanding))throw Error('This date and payment combination does not produce a regular amortizing schedule. Adjust the term or first due date.');
   const paidPrincipal=amount-charge;remaining-=paidPrincipal;total+=amount;finance+=charge;previous=due;
   rows.push({installment:i+1,due,days,payment:dollars(amount),interest:dollars(charge),principal:dollars(paidPrincipal),balance:dollars(remaining)});
   if(byPayment&&remaining===0)break;
  }
  if(remaining!==0)throw Error('This payment would require more than 520 installments. Increase the payment amount or frequency.');
  return {regularPayment:dollars(regular),finalPayment:rows.at(-1).payment,estimatedFinanceCharge:dollars(finance),totalPayments:dollars(total),installmentCount:rows.length,rows,principalCents:principal,rateBps:bps};
 }
 function createAccount(o){
  const p=project(o);
  const terms={principal:String(o.principal),annualRate:String(o.annualRate),contractDate:o.contractDate,firstDue:o.firstDue,count:String(p.rows.length),cadence:o.cadence,monthMode:o.monthMode||'anchor',semiDay1:String(o.semiDay1??'1'),semiDay2:String(o.semiDay2??'15')};
  if(Object.prototype.hasOwnProperty.call(o,'paymentAmount'))terms.paymentAmount=p.regularPayment.toFixed(2);
  return {version:1,terms,events:[]};
 }
 function checkedAccount(a){
  if(!a||a.version!==1||!Array.isArray(a.events)||a.events.length>220)throw Error('Invalid training account.');
  return project(a.terms);
 }
 function ledger(a,asOf){
  const p=checkedAccount(a),start=a.terms.contractDate;
  if(dayDistance(start,asOf)<0)throw Error('As-of date cannot precede the sale date.');
  const cancellation=a.events.find(e=>e.type==='cancellation'&&e.date<=asOf)||null,through=cancellation?cancellation.date:asOf;
  const reversed=new Set(a.events.filter(e=>e.type==='reversal'&&e.date<=through).map(e=>e.target));
  let principal=p.principalCents,unpaidInterest=0,paid=0,interestPaid=0,last=start;
  const entries=[];
  for(const e of a.events){
   if(e.date>through)continue;
   if(e.type==='cancellation'){entries.push({...e});continue}
   if(e.type==='reversal'||reversed.has(e.id)){entries.push({...e,voided:e.type==='payment'});continue}
   if(e.type!=='payment'||!Number.isSafeInteger(e.amountCents)||e.amountCents<=0||!['cash','terminal'].includes(e.method))throw Error('Invalid test payment.');
   unpaidInterest+=interest(principal,p.rateBps,dayDistance(last,e.date));last=e.date;
   if(e.amountCents>principal+unpaidInterest)throw Error('Test payment exceeds its payoff balance.');
   const i=Math.min(unpaidInterest,e.amountCents),q=e.amountCents-i;
   unpaidInterest-=i;principal-=q;paid+=e.amountCents;interestPaid+=i;
   entries.push({...e,interestCents:i,principalCents:q,remainingPrincipalCents:principal});
  }
  unpaidInterest+=interest(principal,p.rateBps,dayDistance(last,through));
  const payoff=principal+unpaidInterest;
  let dueToDate=0,pastDue=0,cumulative=0,nextDue=null;
  for(const row of p.rows){
   const amount=Math.round(row.payment*100);cumulative+=amount;
   if(row.due<=through)dueToDate+=amount;
   if(row.due<through)pastDue+=amount;
   if(!nextDue&&cumulative>paid&&payoff>0)nextDue={date:row.due,amountCents:Math.min(cumulative-paid,amount,payoff)};
  }
  const dueNowCents=Math.min(payoff,Math.max(0,dueToDate-paid)),pastDueCents=Math.min(payoff,Math.max(0,pastDue-paid));
  return {principalCents:cancellation?0:principal,interestCents:cancellation?0:unpaidInterest,payoffCents:cancellation?0:payoff,paidCents:paid,interestPaidCents:interestPaid,dueNowCents:cancellation?0:dueNowCents,pastDueCents:cancellation?0:pastDueCents,nextDue:cancellation?null:nextDue,entries,asOf,cancellation,canceledPrincipalCents:cancellation?principal:0,canceledInterestCents:cancellation?unpaidInterest:0};
 }
 function validateEvent(a,dateValue,id){
  checkedAccount(a);date(dateValue,'posting date');
  if(a.events.some(e=>e.type==='cancellation'))throw Error('The training deal is canceled. No further account postings are allowed.');
  if(dayDistance(a.terms.contractDate,dateValue)<0)throw Error('Posting date cannot precede the sale date.');
  if(a.events.length&&dateValue<a.events.at(-1).date)throw Error('Post test transactions in date order.');
  if(a.events.length>=220)throw Error('Training ledger is full. Start a new test account.');
  if(typeof id!=='string'||!/^[-a-zA-Z0-9]{1,64}$/.test(id)||a.events.some(e=>e.id===id))throw Error('Invalid or duplicate transaction reference.');
 }
 function actor(o){
  const recordedBy=String(o.recordedBy??'').trim(),recordedById=String(o.recordedById??'').trim(),recordedAt=String(o.recordedAt??'');
  if(!recordedBy||recordedBy.length>160||!recordedById||recordedById.length>120||!Number.isFinite(Date.parse(recordedAt)))throw Error('Staff identity and entry timestamp are required. Sign in again.');
  return {recordedBy,recordedById,recordedAt:new Date(recordedAt).toISOString()};
 }
 function postPayment(a,o){
  validateEvent(a,o.date,o.id);
  const amountCents=cents(o.amount,'payment amount');
  if(!['cash','terminal'].includes(o.method))throw Error('Select cash or external terminal.');
  const reference=String(o.reference??'').trim();
  if(reference.length>40||/[0-9][0-9 .-]{11,25}[0-9]/.test(reference))throw Error('Use a short receipt reference only; never enter card or account numbers.');
  if(amountCents>ledger(a,o.date).payoffCents)throw Error('Payment exceeds the simulated payoff. Enter the payoff amount or less.');
  return {...a,events:[...a.events,{id:o.id,type:'payment',date:o.date,amountCents,method:o.method,reference,...actor(o)}]};
 }
 function reversePayment(a,o){
  validateEvent(a,o.date,o.id);
  const voided=new Set(a.events.filter(e=>e.type==='reversal').map(e=>e.target));
  const last=a.events.filter(e=>e.type==='payment'&&!voided.has(e.id)).at(-1);
  if(!last)throw Error('No unreversed test payment.');
  return {...a,events:[...a.events,{id:o.id,type:'reversal',date:o.date,target:last.id,...actor(o)}]};
 }
 const destinations=Object.freeze(['reconditioning','yard','wholesale','scrap','hold']);
 function cancelAccount(a,o){
  validateEvent(a,o.date,o.id);
  const reason=String(o.reason??'').trim();
  if(!reason||reason.length>160||!destinations.includes(o.disposition))throw Error('Enter the cancellation reason and vehicle disposition.');
  return {...a,events:[...a.events,{type:'cancellation',id:o.id,date:o.date,reason,disposition:o.disposition,...actor(o)}]};
 }
 return Object.freeze({dueDates,project,createAccount,ledger,postPayment,reversePayment,cancelAccount,destinations,cents,interest,rate});
});
