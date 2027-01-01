const test=require('node:test'),assert=require('node:assert/strict'),P=require('../staff/bhph-plan.js');
const base={principal:'6000',annualRate:'12',contractDate:'2027-01-01',firstDue:'2027-01-31',count:'24',cadence:'monthly',monthMode:'anchor',semiDay1:'15',semiDay2:'end'};
const create=o=>P.createAccount({...base,...o});
const pay=(a,date,amount,id='pay-1',method='cash')=>P.postPayment(a,{id,date,amount,method});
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
 const prior=P.ledger(a,'2027-01-31');a=P.reversePayment(a,{id:'rev1',date:'2027-02-01'});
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
 const canceled=P.cancelAccount(a,{id:'cancel',date:'2027-02-05',reason:'Engine failed; returning vehicle',disposition:'yard'});
 assert.equal(canceled.events.length,2);
 assert.equal(P.ledger(canceled,'2027-02-04').payoffCents,P.ledger(a,'2027-02-04').payoffCents);
 const l=P.ledger(canceled,'2027-03-15');assert.equal(l.payoffCents,0);assert.equal(l.dueNowCents,0);assert.equal(l.principalCents,0);assert.equal(l.canceledPrincipalCents,before.principalCents);assert.equal(l.canceledInterestCents,before.interestCents);assert.equal(l.paidCents,30000);assert.equal(l.cancellation.disposition,'yard');
 assert.throws(()=>pay(canceled,'2027-03-15','10','after-cancel'),/canceled/);
 assert.throws(()=>P.reversePayment(canceled,{id:'undo',date:'2027-03-15'}),/canceled/);
});
