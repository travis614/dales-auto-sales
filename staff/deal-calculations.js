/* Dales Deal Manager — pure, testable calculation helpers.
   Fee table verified 2026-12-30 against Oregon DMV Chapter M (07/01/26).
   This is an estimate for ordinary used Oregon passenger vehicles, not a DMV quote. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DalesDealCalculations = api;
})(typeof globalThis === 'object' ? globalThis : this, function() {
  'use strict';
  const rates = Object.freeze({
    low: [101,126], mid: [106,136], high: [116,216], electric: [192,376]
  });
  const frequency = Object.freeze({weekly:52, biweekly:26, semimonthly:24, monthly:12});
  const feeSource = 'https://www.oregon.gov/odot/dmv/pages/fees/vehicle.aspx';
  function cents(value, label) {
    if (value === '' || value == null || !Number.isFinite(Number(value)) || Number(value)<0)
      throw new Error(label+' must be a nonnegative amount.');
    const n = Math.round(Number(value)*100);
    if (!Number.isSafeInteger(n) || n>100000000) throw new Error(label+' is outside supported range.');
    return n;
  }
  function feeEstimate(d) {
    const warnings=[], items=[];
    if (d.vehicleClass !== 'used-passenger') throw new Error('Other vehicle classes require a manual DMV fee quote.');
    const allowed = ['gas','diesel','hybrid','plug-in-hybrid','electric','other'];
    if (!allowed.includes(d.fuel)) throw new Error('Confirm vehicle fuel type.');
    if (d.mpgVerified !== true && d.fuel !== 'electric') throw new Error('Verify the manufacturer combined MPG before quoting DMV fees.');
    const mpg = Number(d.mpg);
    if (d.fuel !== 'electric' && (d.mpg===''||d.mpg==null||!Number.isFinite(mpg)||mpg<0||!Number.isInteger(mpg)))
      throw new Error('Enter verified whole-number combined MPG.');
    const band=d.fuel==='electric'?'electric':mpg<20?'low':mpg<40?'mid':'high';
    if (!['title-only','valid-plates','new-plates','renew','transfer-valid','transfer-renew'].includes(d.registration))
      throw new Error('Confirm the registration and plate transaction.');
    if (!['oregon','out-of-state'].includes(d.titleOrigin)) throw new Error('Confirm title origin.');
    if (typeof d.reconstructed !== 'boolean') throw new Error('Confirm reconstructed title status.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date||'') || !Number.isFinite(Date.parse(d.date))) throw new Error('Enter the DMV transaction date.');
    if(d.date<'2026-07-01')throw new Error('Older transactions require the applicable historical fee schedule.');
    const regDue=['new-plates','renew','transfer-renew'].includes(d.registration);
    if (d.date>='2027-07-01' && regDue && band==='electric') throw new Error('Review new Oregon EV road-charge rules before quoting registration.');
    if (d.date>='2028-07-01' && regDue && ['hybrid','plug-in-hybrid'].includes(d.fuel)) throw new Error('Review hybrid road-charge rules before quoting registration.');
    if(d.date>='2027-07-01')warnings.push('Recheck current DMV fee schedules; this table was verified December 30, 2026.');
    if (d.orego && !['high','electric'].includes(band)) throw new Error('Review OReGO eligibility and fee treatment manually.');
    items.push({label:'Oregon title',amount:rates[band][0],box:'title'});
    if(regDue) {
      if(d.orego!==true && d.orego!==false && ['high','electric'].includes(band))throw new Error('Confirm OReGO enrollment.');
      items.push({label:'Two-year registration',amount:d.orego?86:rates[band][1],box:'registration'});
      const county=String(d.county||'').trim().toLowerCase();
      if(!'baker benton clackamas clatsop columbia coos crook curry deschutes douglas gilliam grant harney hood_river jackson jefferson josephine klamath lake lane lincoln linn malheur marion morrow multnomah polk sherman tillamook umatilla union wallowa wasco washington wheeler yamhill'.split(' ').includes(county.replace(/\s+/g,'_')))throw new Error('Confirm the Oregon county where the vehicle is kept.');
      if(county==='multnomah')items.push({label:'Multnomah County registration',amount:112,box:'county'});
      if(['washington','clackamas'].includes(county))items.push({label:'County registration',amount:60,box:'county'});
    }
    if(d.registration==='new-plates')items.push({label:'Standard plates (pair)',amount:26,box:'registration',newPlates:true});
    if(d.registration.startsWith('transfer'))items.push({label:'Plate transfer',amount:30,box:'transfer'});
    if(d.titleOrigin==='out-of-state'||d.reconstructed) {
      warnings.push('MANUAL: Review and complete required VIN inspection. Verify who may inspect; never pre-certify.');
      if(!['collect','already-paid','not-required-confirmed'].includes(d.vinFee))throw new Error('Confirm VIN inspection fee disposition.');
      if(d.vinFee==='collect')items.push({label:'VIN inspection',amount:9,box:'vin'});
    }
    if(d.titleOrigin==='out-of-state')warnings.push('MANUAL: Review secure odometer disclosure (Form 403) and existing title/reassignment disclosure before submission.');
    if(d.registration.startsWith('transfer'))warnings.push('Verify ownership of the vehicle from which plates are transferred and whether registration/county fees are due.');
    if(d.additionalDmvFee!==undefined && d.additionalDmvFee!=='') {
      const n=cents(d.additionalDmvFee,'Additional DMV fees');
      if(n){if(!String(d.additionalDmvReason||'').trim())throw new Error('Describe additional DMV fees.');items.push({label:String(d.additionalDmvReason),amount:n/100,box:d.additionalDmvCategory||''});}
    }
    warnings.push('Confirm fees with DMV before finalizing, including special plates, late transfers and exceptions.');
    return {band,items,total:items.reduce((sum,i)=>sum+Math.round(i.amount*100),0)/100,warnings,feeSource};
  }
  // Form 735-226 (4-26) has separate county and transfer boxes but no
  // new-plate box. New plates are included with registration and explained
  // in remarks. Separately issued trip permits are not part of this remittance.
  function form226Fees(fees) {
    const boxes={title:0,vin:0,late:0,registration:0,county:0,replacement:0,transfer:0};
    let separate=0,newPlates=0,all=0;
    for(const item of fees.items){
      const n=cents(item.amount,item.label||'DMV fee');
      all+=n;if(!n)continue;
      if(item.box==='permit'){separate+=n;continue;}
      if(!Object.hasOwn(boxes,item.box))throw new Error('Select the Form 226 fee category for '+item.label+'.');
      boxes[item.box]+=n;
      if(item.newPlates)newPlates+=n;
    }
    if(all!==cents(fees.total,'DMV fees'))throw new Error('DMV fee breakdown does not match the deal total.');
    return {boxes,total:all-separate,separate,newPlates};
  }
  function dealTotals(d, dmv) {
    const price=cents(d.price,'Sale price'), doc=cents(d.docFee??50,'Document processing fee');
    if(doc>5000)throw new Error('Dales document fee must be $50 or less.');
    const fees=cents(dmv.total,'DMV fees'), trade=cents(d.tradeAllowance??0,'Trade allowance'),
      payoff=cents(d.tradePayoff??0,'Trade payoff'), down=cents(d.downPayment??0,'Down payment');
    if(payoff && !trade)throw new Error('Confirm trade-in allowance and payoff.');
    const amount=price+doc+fees+payoff-trade-down;
    if(amount<0)throw new Error('Credits exceed the deal total; review overpayment.');
    return {price:price/100,documentFee:doc/100,dmvFees:fees/100,tradeAllowance:trade/100,tradePayoff:payoff/100,downPayment:down/100,totalBeforeCredits:(price+doc+fees)/100,amountDue:amount/100};
  }
  function paymentEstimate(amount, apr, cadence, count) {
    const principal=cents(amount,'Amount financed'), annual=Number(apr), perYear=frequency[cadence], n=Number(count);
    if(!principal)throw new Error('Amount financed must be positive.');
    if(apr===''||apr==null||!Number.isFinite(annual)||annual<0||annual>100)throw new Error('Enter a valid APR for estimation; confirm lawful rate separately.');
    if(!perYear||!Number.isInteger(n)||n<1||n>520)throw new Error('Enter a valid frequency and number of installments.');
    const r=annual/100/perYear;
    const payment=Math.round(r?principal*r/(-Math.expm1(-n*Math.log1p(r))):principal/n);
    let balance=principal,total=0,last=0,rows=[];
    for(let i=1;i<=n;i++){
      const interest=Math.round(balance*r);
      const due=i===n?balance+interest:Math.min(payment,balance+interest);
      balance=balance+interest-due; total+=due; last=due;
      rows.push({installment:i,payment:due/100,interest:interest/100,balance:balance/100});
      if(balance===0&&i<n)throw new Error('Payment rounding would retire balance early; review schedule.');
    }
    return {regularPayment:payment/100,finalPayment:last/100,estimatedFinanceCharge:(total-principal)/100,totalPayments:total/100,rows,disclaimer:'Estimate of regular periodic amortization only. Not a retail installment contract or legal APR disclosure. Confirm actual dates, fees, contract terms and lawful rate in the approved financing system.'};
  }
  return Object.freeze({feeEstimate,form226Fees,dealTotals,paymentEstimate,frequency,feeSource});
});
