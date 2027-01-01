const test=require('node:test'),assert=require('node:assert/strict'),P=require('../staff/bhph-plan.js');
const base={principal:'6000',annualRate:'12',contractDate:'2027-01-01',firstDue:'2027-01-31',count:'24',cadence:'monthly',monthMode:'anchor',semiDay1:'15',semiDay2:'end'};
const create=o=>P.createAccount({...base,...o});
const staff={recordedBy:'Training Clerk',recordedById:'fixture-clerk',recordedAt:'2027-01-01T17:00:00.000Z'};
const pay=(a,date,amount,id='pay-1',method='cash')=>P.postPayment(a,{id,date,amount,method,...staff});
test('four frequencies and end of month, including leap year',()=>{
 assert.deepEqual(P.dueDates({...base,count:4}),['2027-01-31','2027-02-28','2027-03-31','2027-04-30']);
 assert.deepEqual(P.dueDates({...base,contractDate:'2028-01-01',firstDue:'2028-02-29',monthMode:'end',count:3}),['2028-02-29','2028-03-31','2028-04-30']);
 assert.deepEqual(P.dueDates({...base,count:4,cadence:'weekly'}),['2027-01-31','2027-02-07','2027-02-14','2027-02-21']);
 assert.deepEqual(P.dueDates({...base,count:4,cadence:'biweekly'}),['2027-01-31','2027-02-14','2027-02-28','2027-03-14']);
 assert.deepEqual(P.dueDates({...base,count:4,cadence:'semimonthly'}),['2027-01-31','2027-02-15','2027-02-28','2027-03-15']);
});
test('daily simple interest, adjustable annual rate and exact cent balances',()=>{
 assert.equal(P.interest(600000,1200,30),5918);
 for(const cadence of ['weekly','biweekly','semimonthly','monthly']){
  const p=P.project({...base,cadence});assert.equal(p.rows.at(-1).balance,0);
  assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.principal*100),0),600000);
  assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.interest*100),0),Math.round(p.estimatedFinanceCharge*100));
  assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.payment*100),0),Math.round(p.totalPayments*100));
 }
 assert.equal(P.project({...base,annualRate:'0'}).regularPayment,250);
 assert.ok(P.project({...base,annualRate:'18'}).regularPayment>P.project(base).regularPayment);
});
test('posting every projected installment matches scheduled principal and pays off',()=>{
 let a=create();const p=P.project(a.terms);
 for(const r of p.rows)a=pay(a,r.due,r.payment.toFixed(2),'p-'+r.installment,'terminal');
 const l=P.ledger(a,p.rows.at(-1).due);assert.equal(l.payoffCents,0);assert.equal(l.principalCents,0);assert.equal(l.paidCents,Math.round(p.totalPayments*100));assert.equal(l.pastDueCents,0);
});
test('partial cash, early terminal and later payoff; as-of is historical',()=>{
 let a=create(),first=P.project(a.terms).rows[0];
 a=pay(a,first.due,'20.00');
 const l=P.ledger(a,first.due);assert.equal(l.principalCents,600000);assert.equal(l.interestCents,3918);assert.equal(l.dueNowCents,Math.round(first.payment*100)-2000);assert.equal(l.pastDueCents,0);
 const later=P.ledger(a,'2027-02-01');assert.ok(later.pastDueCents>0);assert.ok(later.interestCents>l.interestCents);
 a=pay(a,'2027-02-02','100.00','p2','terminal');assert.ok(P.ledger(a,'2027-02-02').principalCents<600000);assert.equal(P.ledger(a,first.due).paidCents,2000);
 const payoff=P.ledger(a,'2027-02-10').payoffCents;a=pay(a,'2027-02-10',(payoff/100).toFixed(2),'p3');assert.equal(P.ledger(a,'2027-03-01').payoffCents,0);
});
test('reverses latest active payment and keeps journal, historical balance preserved',()=>{
 let a=pay(create(),'2027-01-31','300.00');
 const prior=P.ledger(a,'2027-01-31');a=P.reversePayment(a,{id:'rev1',date:'2027-02-01',...staff});
 assert.equal(a.events.length,2);assert.equal(P.ledger(a,'2027-01-31').principalCents,prior.principalCents);
 const l=P.ledger(a,'2027-02-01');assert.equal(l.paidCents,0);assert.equal(l.principalCents,600000);assert.equal(l.entries[0].voided,true);
 assert.throws(()=>P.reversePayment(a,{id:'rev2',date:'2027-02-02'}),/No unreversed/);
});
test('validation prevents incorrect schedule, duplicate and invalid or excessive payments',()=>{
 for(const o of [{annualRate:'-1'},{annualRate:'12.001'},{firstDue:'2027-02-30'},{firstDue:'2027-01-01'},{count:'0'},{count:'1.5'},{cadence:'semimonthly',semiDay1:'25',semiDay2:'15'}])assert.throws(()=>create(o),JSON.stringify(o));
 const a=pay(create(),'2027-01-31','100.00');
 assert.throws(()=>pay(a,'2027-01-31','20.00'),/duplicate/);
 assert.throws(()=>pay(a,'2027-01-30','10','old'),/date order/);
 assert.throws(()=>pay(a,'2027-02-01','10000','high'),/exceeds/);
 assert.throws(()=>pay(a,'2027-02-01','0','zero'));
 assert.throws(()=>P.postPayment(a,{id:'card',date:'2027-02-01',amount:2,method:'terminal',reference:'4111111111111111'}),/card or account/);
});
test('cash payments are not applied to principal until accrued interest is met',()=>{
 let a=create({annualRate:'12'});a=pay(a,'2027-01-31','10');
 const l=P.ledger(a,'2027-01-31');assert.equal(l.principalCents,600000);assert.equal(l.interestCents,4918);
});
test('sale cancellation retains history, stops accrual and prevents account postings',()=>{
 const a=pay(create(),'2027-01-31','300.00'),before=P.ledger(a,'2027-02-05');
 const canceled=P.cancelAccount(a,{id:'cancel',date:'2027-02-05',reason:'Engine failed; returning vehicle',disposition:'yard',...staff});
 assert.equal(canceled.events.length,2);
 assert.equal(P.ledger(canceled,'2027-02-04').payoffCents,P.ledger(a,'2027-02-04').payoffCents);
 const l=P.ledger(canceled,'2027-03-15');assert.equal(l.payoffCents,0);assert.equal(l.dueNowCents,0);assert.equal(l.principalCents,0);assert.equal(l.canceledPrincipalCents,before.principalCents);assert.equal(l.canceledInterestCents,before.interestCents);assert.equal(l.paidCents,30000);assert.equal(l.cancellation.disposition,'yard');
 assert.throws(()=>pay(canceled,'2027-03-15','10','after-cancel'),/canceled/);
 assert.throws(()=>P.reversePayment(canceled,{id:'undo',date:'2027-03-15'}),/canceled/);
});
test('agreed payment derives installment count and a final installment no greater than the agreement',()=>{
 for(const cadence of ['weekly','biweekly','semimonthly','monthly']){
  const o={...base,cadence,paymentAmount:'300.00',count:'1'};
  const p=P.project(o);
  assert.equal(p.regularPayment,300);assert.equal(p.installmentCount,p.rows.length);
  assert.ok(p.installmentCount>1);assert.ok(p.finalPayment>0&&p.finalPayment<=300);
  assert.equal(p.rows.at(-1).balance,0);
  assert.ok(p.rows.slice(0,-1).every(r=>r.payment===300));
  assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.principal*100),0),600000);
  assert.equal(p.rows.reduce((n,r)=>n+Math.round(r.payment*100),0),Math.round(p.totalPayments*100));
  const a=P.createAccount(o);assert.equal(a.terms.count,String(p.installmentCount));assert.equal(a.terms.paymentAmount,'300.00');
  assert.deepEqual(P.project(a.terms),p);
 }
});
test('zero rate gives exact installments and remaining cents; large amount gives single payment',()=>{
 const o={...base,principal:'1000.01',annualRate:'0',paymentAmount:'250'};
 const p=P.project(o);assert.equal(p.installmentCount,5);assert.equal(p.finalPayment,0.01);assert.equal(p.totalPayments,1000.01);
 const q=P.project({...o,paymentAmount:'2000'});assert.equal(q.installmentCount,1);assert.equal(q.finalPayment,1000.01);
 const exact=P.project({...o,principal:'1000'});assert.equal(exact.installmentCount,4);assert.equal(exact.finalPayment,250);
});
test('higher payments, lower principal, and frequency recalculate schedule rather than using old count',()=>{
 const o={...base,paymentAmount:'250',count:'100'};
 const p=P.project(o);
 assert.ok(P.project({...o,paymentAmount:'350'}).installmentCount<p.installmentCount);
 assert.ok(P.project({...o,principal:'4000'}).installmentCount<p.installmentCount);
 assert.ok(P.project({...o,annualRate:'18'}).installmentCount>=p.installmentCount);
 assert.ok(P.project({...o,cadence:'weekly'}).installmentCount<p.installmentCount);
 assert.equal(P.project({...o,count:'1'}).installmentCount,p.installmentCount);
});
test('invalid payment, non-amortizing payment or too-long schedule rejected',()=>{
 for(const amount of ['',null,'0','-10','10.001','5'])assert.throws(()=>P.project({...base,paymentAmount:amount}));
 assert.throws(()=>P.project({...base,annualRate:'0',paymentAmount:'1.00'}),/more than 520 installments/);
});
test('amount-driven account accepts on-time payments to exact zero and old account schedule remains intact',()=>{
 const pOld=P.project(base);
 const old=P.createAccount(base);assert.equal(old.terms.paymentAmount,undefined);assert.deepEqual(P.project(old.terms),pOld);
 let a=P.createAccount({...base,paymentAmount:'450.00'});const p=P.project(a.terms);
 for(const r of p.rows)a=pay(a,r.due,r.payment.toFixed(2),'amount-fixture-'+r.installment);
 assert.equal(P.ledger(a,p.rows.at(-1).due).payoffCents,0);
});

test('payment audit records the authenticated actor and preserves legacy un-attributed history',()=>{
 const a=pay(create(),'2027-01-31','100.00');
 const e=P.ledger(a,'2027-01-31').entries[0];assert.equal(e.recordedBy,staff.recordedBy);assert.equal(e.recordedById,staff.recordedById);assert.equal(e.recordedAt,staff.recordedAt);
 assert.throws(()=>P.postPayment(a,{id:'missing-actor',date:'2027-02-01',amount:'10',method:'cash'}),/Staff identity/);
 const old={...a,events:[{id:'old',type:'payment',date:'2027-01-31',amountCents:10000,method:'cash',reference:''}]};
 assert.equal(P.ledger(old,'2027-01-31').entries[0].recordedBy,undefined);
 const reversed=P.reversePayment(a,{id:'reverse-audit',date:'2027-02-01',...staff,recordedBy:'Other Clerk'});
 assert.equal(reversed.events[0].recordedBy,'Training Clerk');assert.equal(reversed.events[1].recordedBy,'Other Clerk');
});
