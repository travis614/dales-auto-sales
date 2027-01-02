/* Manager-only private deal editing; intake remains the authoritative vehicle source. */
let dealMPGRequest=0,dealMPGOptions=[],dealMPGNotice='';
let dealCurrent=null,dealPayload=null,dealRevision=null,dealBusy=false,dealDirty=false,dealMessage='',dealError=false;
function dealSignedInRep(){if(typeof identity==='undefined'||!identity)return '';return String(identity.name||'').trim()||String(identity.email||'').trim()}
function dealApplyRepresentative(d){
 if(!d||d.bhphTestAccount||d.trainingReversal)return false;
 const name=dealSignedInRep();if(!name)return false;
 const id=typeof identity!=='undefined'?identity?.id:null,changed=d.salesperson!==name||(id&&d.salespersonUserId!==id);
 d.salesperson=name;if(id)d.salespersonUserId=id;return !!changed;
}
function dealRepresentativeField(){
 const d=dealPayload||{},closed=!!(d.bhphTestAccount||d.trainingReversal);
 const value=closed?d.salesperson||'Not recorded':dealSignedInRep()||d.salesperson||'';
 return '<label class="field"><span>Dealer representative (automatic)</span><input readonly value="'+esc(value)+'"></label>';
}
function dealReset(){dealMPGRequest++;dealMPGOptions=[];dealMPGNotice='';if(typeof dealClearPrint==='function')dealClearPrint();if(typeof dealClosePDF==='function')dealClosePDF();if(typeof dealAccountsReset==='function')dealAccountsReset();dealCurrent=null;dealPayload=null;dealRevision=null;dealBusy=false;dealDirty=false;dealMessage='';dealError=false}
function dealDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
function dealDefaults(row){const v=row.vehicle||{};return {date:dealDate(),vehicle:{...v,bodyStyle:dealNormalizeBodyStyle(v.bodyStyle),mileage:v.mileage||''},owner:{name:'',id:'',dob:'',phone:'',email:'',address:{street:'',city:'',state:'OR',zip:'',county:''},mailing:{}},additionalOwners:[{}],trade:{},price:row.advertised_price??'',docFee:50,downPayment:0,tradeAllowance:0,tradePayoff:0,vehicleClass:'used-passenger',fuel:'',mpg:'',mpgVerified:false,titleOrigin:'',reconstructed:'',registration:'',orego:'',vinFee:'',county:'',financing:'cash',dealerSubmits:true,cadence:'monthly',count:'',apr:'',firstDue:'',bhphDraft:{paymentAmount:'',monthMode:'anchor',semiDay1:'1',semiDay2:'15'},condition:'',warranty:'',additionalDmvFee:0,additionalDmvReason:'',additionalDmvCategory:'',feeMode:'auto',manualDmv:{title:'',registration:'',plates:'',vin:'',permit:'',other:'',county:0,late:0,replacement:0,otherCategory:'',reason:''}}}
function dealValue(k){const v=k.split('.').reduce((v,x)=>v?.[x],dealPayload);return v??({'nmvtis.status':'required','nmvtis.provider':'VinAudit','bhphDraft.monthMode':'anchor','bhphDraft.semiDay1':'1','bhphDraft.semiDay2':'15'}[k])}
function dealSet(k,v){let a=dealPayload,parts=k.split('.');while(parts.length>1){let key=parts.shift();a[key]??={};a=a[key]}a[parts[0]]=v;dealDirty=true}
const dealMoney=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
// Required markers reflect the existing document-generation checks, not draft saves.
function dealRequirement(k,d=dealPayload){
 if(!d)return '';
 const both='Required for purchase order and Oregon 226';
 const po='Required for purchase order';
 const dmv='Required for Oregon 226';
 const auto=d.feeMode!=='manual';
 if(k==='nmvtis.status')return 'Required for retail paperwork';
 if(k==='nmvtis.exemption')return d.nmvtis?.status==='exempt'?'Required for documented exception':'';
 if(k==='nmvtis.details')return d.nmvtis?.status==='exempt'||d.nmvtis?.findings==='disclosed'?'Required for exception or written disclosure':'';
 if(['nmvtis.reportDate','nmvtis.titleVerified','nmvtis.findings'].includes(k))return (d.nmvtis?.status||'required')==='required'?'Required for vehicle history review':'';
 const regDue=['new-plates','renew','transfer-renew'].includes(d.registration);
 const coOwner=!!String(d.additionalOwners?.[0]?.name||'').trim();
 if(['owner.name','owner.address.street','owner.address.city','owner.address.state','owner.address.zip','vehicle.vin','vehicle.year','vehicle.make','vehicle.model','titleOrigin','reconstructed','registration','price','docFee','downPayment','tradeAllowance','tradePayoff','feeMode','financing','date'].includes(k))return both;
 if(k==='date')return auto?both:po;
 if(['condition','warranty'].includes(k))return po;
 if(['owner.id','owner.dob','vehicle.bodyStyle'].includes(k))return d.dealerSubmits?dmv:'';
 if(k==='vehicle.bodyStyleOther')return d.vehicle?.bodyStyle==='OTHER'&&d.dealerSubmits?dmv:'';
 if(k==='owner.address.county')return auto&&regDue&&!d.vehicleAddress?.county?both:d.dealerSubmits?dmv:'';
 if(k==='fuel')return auto?both:d.dealerSubmits?dmv:'';
 if(k==='mpg'||k==='mpgVerified')return d.fuel==='electric'?'':auto?both:d.dealerSubmits?dmv:'';
 if(k==='dealerSubmits')return Number(d.docFee)>0?both:'';
 if(k==='orego')return auto&&regDue&&(d.fuel==='electric'||Number(d.mpg)>=40)?both:'';
 if(k==='vinFee')return auto&&(d.titleOrigin==='out-of-state'||String(d.reconstructed)==='true')?both:'';
 if(k==='manualDmv.otherCategory')return !auto&&Number(d.manualDmv?.other)>0&&d.dealerSubmits?dmv:'';
 if(['manualDmv.county','manualDmv.late','manualDmv.replacement'].includes(k))return '';
 if(k.startsWith('manualDmv.'))return !auto?both:'';
 if(k==='additionalDmvCategory')return auto&&Number(d.additionalDmvFee)>0&&d.dealerSubmits?dmv:'';
 if(k==='additionalDmvReason')return auto&&Number(d.additionalDmvFee)>0?both:'';
 if(k.startsWith('vehicleAddress.')&&Object.values(d.vehicleAddress||{}).some(v=>String(v||'').trim()))return both;
 if(k.startsWith('owner.mailing.')&&Object.values(d.owner?.mailing||{}).some(v=>String(v||'').trim()))return d.dealerSubmits?dmv:'';
 if(['additionalOwners.0.id','additionalOwners.0.dob','survivorship'].includes(k))return coOwner&&d.dealerSubmits?dmv:'';
 if(['apr','bhphDraft.paymentAmount','cadence','firstDue'].includes(k))return d.financing==='in-house'?both:'';
 if(['lienholder.name','lienholder.address'].includes(k))return d.financing==='outside'&&d.dealerSubmits?dmv:'';
 if(k==='fuelDescription')return d.fuel==='other'&&d.dealerSubmits?dmv:'';
 if(k==='bhphDraft.monthMode')return d.financing==='in-house'&&d.cadence==='monthly'?both:'';
 if(['bhphDraft.semiDay1','bhphDraft.semiDay2'].includes(k))return d.financing==='in-house'&&d.cadence==='semimonthly'?both:'';
 if(['trade.year','trade.make','trade.model','trade.vin'].includes(k))return Number(d.tradeAllowance)>0||Number(d.tradePayoff)>0||d.trade?.vin?po:'';
 return '';
}
function dealRefreshRequired(){
 for(const el of app.querySelectorAll('[data-deal-field]')){
  const reason=dealRequirement(el.dataset.dealField);const mark=el.closest('label')?.querySelector('.deal-required-mark');
  if(mark){mark.hidden=!reason;mark.title=reason}
  if(reason)el.setAttribute('aria-required','true');else el.removeAttribute('aria-required');
 }
}
function dealField(label,k,type='text',opts){const v=dealValue(k)??'';const reason=dealRequirement(k);const dis=(dealBusy?' disabled':'')+(reason?' aria-required="true"':'');return '<label class="field"><span>'+esc(label)+' <span class="deal-required-mark" aria-hidden="true" title="'+esc(reason)+'"'+(reason?'':' hidden')+'>*</span></span>'+(opts?'<select data-deal-field="'+esc(k)+'"'+dis+'><option value="">Select…</option>'+opts.map(([val,name])=>'<option value="'+esc(val)+'" '+(String(v)===String(val)?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select>':type==='textarea'?'<textarea rows="3" maxlength="800" data-deal-field="'+esc(k)+'"'+dis+'>'+esc(v)+'</textarea>':type==='checkbox'?'<input type="checkbox" data-deal-field="'+esc(k)+'"'+(v===true?' checked':'')+dis+'>':'<input autocomplete="off" data-deal-field="'+esc(k)+'" type="'+type+'" '+(type==='number'?'min="0" step="0.01"':'maxlength="160"')+' value="'+esc(v)+'"'+dis+'>')+'</label>'}
const dealOptions=(...items)=>items.map(x=>Array.isArray(x)?x:[x,x]);
const dealBodyStyles=[['2D','2D - Coupe / two-door'],['4D','4D - Sedan / four-door'],['MPV','MPV - SUV / multipassenger vehicle'],['PU','PU - Pickup'],['OTHER','Other DMV code']];
function dealNormalizeBodyStyle(value){
 const v=String(value||'').trim().toUpperCase();
 const aliases={'COUPE':'2D','TWO-DOOR':'2D','2 DOOR':'2D','2-DOOR':'2D','SEDAN':'4D','FOUR-DOOR':'4D','4 DOOR':'4D','4-DOOR':'4D','SUV':'MPV','SPORT UTILITY VEHICLE':'MPV','MULTIPASSENGER VEHICLE':'MPV','PICKUP':'PU','PICKUP TRUCK':'PU'};
 return aliases[v]||v;
}
function dealBodyStyleField(){
 const v=dealNormalizeBodyStyle(dealValue('vehicle.bodyStyle')),opts=[...dealBodyStyles];
 if(v&&!opts.some(([code])=>code===v))opts.splice(opts.length-1,0,[v,'Existing: '+v+' (verify against title)']);
 return dealField('Body style (DMV)','vehicle.bodyStyle','text',opts)+(v==='OTHER'?dealField('Other DMV body style code (as shown on title)','vehicle.bodyStyleOther'):'');
}
function dealBodyStyleCode(v){
 const style=dealNormalizeBodyStyle(v.bodyStyle);
 const code=style==='OTHER'?String(v.bodyStyleOther||'').trim().toUpperCase():style;
 if(code&&(!/^[A-Z0-9]{1,6}$/.test(code)||code==='OTHER'))throw Error('Select a DMV body style or enter the short code from the title.');
 return code;
}
const dealFeeCategories=[['title','Title fee'],['vin','VIN inspection'],['late','Late title fee'],['registration','Registration / renewal / new plates'],['county','County registration'],['replacement','Replacement fee'],['transfer','Plate transfer'],['permit','Separate trip permit (not on Form 226)']];
function dealFees(d){
 if(d.feeMode!=='manual')return DalesDealCalculations.feeEstimate({...d,county:d.vehicleAddress?.county||d.owner.address.county,orego:d.orego===''?'':d.orego===true||d.orego==='true',reconstructed:d.reconstructed===''?'':d.reconstructed===true||d.reconstructed==='true'});
 const m=d.manualDmv||{};if(!m.reason?.trim())throw Error('Enter the reason and verified DMV fee breakdown.');
 const transfer=String(d.registration||'').startsWith('transfer');
 const fields=[
  ['title','Title','title'],['registration','Registration / renewal','registration'],
  ['plates',transfer?'Plate transfer':'New plates',transfer?'transfer':'registration'],
  ['vin','VIN inspection','vin'],['permit','Trip permit','permit'],['other','Other DMV fees',m.otherCategory||''],
  ['county','County registration','county',true],['late','Late title','late',true],['replacement','Replacement fee','replacement',true]
 ];
 const items=fields.map(([k,label,box,optional])=>{
  const v=optional&&(m[k]===''||m[k]==null)?0:m[k];
  if(v===''||v==null||!Number.isFinite(Number(v))||Number(v)<0)throw Error('Enter verified '+label+' fee (0 if not due).');
  return {label,amount:Math.round(Number(v)*100)/100,box,...(k==='plates'&&!transfer?{newPlates:true}:{})};
 });
 return {items,total:items.reduce((a,i)=>a+Math.round(i.amount*100),0)/100,warnings:['Manual DMV fees: '+m.reason,'Enter state registration and county separately; do not count either fee twice.']};
}
function dealResults(){const d=dealPayload;if(!d)throw Error('No deal open');const fees=dealFees(d),totals=DalesDealCalculations.dealTotals(d,fees);let payment=null;if(d.financing==='in-house')payment=typeof bhphTerms==='function'?DalesBHPHPlan.project(bhphTerms(d,totals.amountDue)):DalesDealCalculations.paymentEstimate(totals.amountDue,d.apr,d.cadence,d.count);return {fees,totals,payment}}
function dealSummary(){try{const {fees,totals,payment}=dealResults();let formFeeNote='';if(dealPayload.dealerSubmits){try{const f=DalesDealCalculations.form226Fees(fees);formFeeNote='<div><small>Form 226 total</small> <strong>'+dealMoney(f.total/100)+'</strong></div>'+(f.separate?'<div><small>Separate trip permit (not on 226)</small> <strong>'+dealMoney(f.separate/100)+'</strong></div>':'')}catch(e){formFeeNote='<div class="wide muted">'+esc(e.message)+'</div>'}}return '<div class="grid two">'+fees.items.map(i=>'<div><small>'+esc(i.label)+'</small><strong> '+dealMoney(i.amount)+'</strong></div>').join('')+'<div><small>Total DMV fees</small> <strong>'+dealMoney(fees.total)+'</strong></div>'+formFeeNote+'<div><small>Document fee</small> <strong>'+dealMoney(totals.documentFee)+'</strong></div><div><small>Cash price with fees</small> <strong>'+dealMoney(totals.totalBeforeCredits)+'</strong></div><div><small>Balance due / estimated financed</small> <strong>'+dealMoney(totals.amountDue)+'</strong></div>'+(payment?'<div><small>Estimated regular payment</small> <strong>'+dealMoney(payment.regularPayment)+'</strong></div><div><small>Estimated final payment</small> <strong>'+dealMoney(payment.finalPayment)+'</strong></div><div><small>Estimated finance charge</small> <strong>'+dealMoney(payment.estimatedFinanceCharge)+'</strong></div>':'')+'</div>'+fees.warnings.map(w=>'<p class="muted">'+esc(w)+'</p>').join('')}catch(e){return '<p class="muted">'+esc(e.message)+'</p>'}}
function dealCard(title,content){return '<section class="card"><h2>'+title+'</h2><div class="grid two">'+content+'</div></section>'}
function dealAddr(prefix,label){return dealField(label+' street',prefix+'.street')+dealField('City',prefix+'.city')+dealField('State',prefix+'.state')+dealField('ZIP',prefix+'.zip')+dealField('County',prefix+'.county')}
function dealEditor(){let d=dealPayload;
return '<section class="card"><div class="inline between"><h2>'+esc(listingTitle(dealCurrent.vehicle))+'</h2><button data-deal-action="back">'+((typeof dealAccountsIsOpen==='function'&&dealAccountsIsOpen())?'Back to customer accounts':'Back to deals')+'</button></div><p class="muted">Private draft · Stock '+esc(d.vehicle.stock||'—')+' · '+(dealRevision?'Saved revision '+dealRevision:'Not saved')+'</p><p class="muted"><span class="deal-required-mark" aria-hidden="true">*</span> Required to print the deal packet. Required fields change with your selections. Drafts can be saved incomplete.</p></section>'+
dealCard('Purchaser',dealField('Full legal name (last, first, middle)','owner.name')+dealField('Oregon DL / ID / customer #','owner.id')+dealField('Date of birth','owner.dob','date')+dealField('Phone','owner.phone','tel')+dealField('Email (optional)','owner.email','email')+dealAddr('owner.address','Residence')+dealAddr('owner.mailing','Mailing if different')+dealField('Co-purchaser legal name (optional)','additionalOwners.0.name')+dealField('Co-purchaser ID','additionalOwners.0.id')+dealField('Co-purchaser birth date','additionalOwners.0.dob','date')+dealField('Joint ownership survivorship','survivorship','text',dealOptions(['yes','Yes'],['no','No'])))+
dealCard('Vehicle and title',dealField('Sale / DMV transaction date','date','date')+dealField('VIN','vehicle.vin')+dealField('Year','vehicle.year')+dealField('Make','vehicle.make')+dealField('Model','vehicle.model')+dealBodyStyleField()+dealField('Color','vehicle.color')+dealField('Odometer','vehicle.mileage','number')+dealField('Oregon title number','oregonTitleNumber')+dealField('Present Oregon plate','presentOregonPlate')+dealField('Other title brand / disclosure (if any)','titleBrand')+dealField('Title origin','titleOrigin','text',dealOptions(['oregon','Oregon'],['out-of-state','Out of state']))+dealField('Reconstructed title','reconstructed','text',dealOptions(['true','Yes'],['false','No']))+dealField('Fuel type','fuel','text',dealOptions(['gas','Gasoline'],['diesel','Diesel'],['hybrid','Hybrid'],['plug-in-hybrid','Plug-in hybrid'],['electric','All electric'],['other','Other']))+dealField('Manufacturer combined MPG','mpg','number')+dealField('MPG verified','mpgVerified','checkbox')+(d.fuel==='other'?dealField('Other fuel description','fuelDescription'):'')+'<div class="field wide" id="deal-mpg-panel">'+dealMPGPanel()+'</div>'+dealAddr('vehicleAddress','Vehicle kept at (if different)')+dealField('Registration / plate action','registration','text',dealOptions(['title-only','Title only'],['valid-plates','Keep valid Oregon plates'],['new-plates','New plates + registration'],['renew','Renew existing plates'],['transfer-valid','Transfer valid plates'],['transfer-renew','Transfer + registration']))+dealField('OReGO enrollment (40+ MPG / EV)','orego','text',dealOptions(['true','Enrolled'],['false','Not enrolled']))+dealField('VIN inspection fee disposition','vinFee','text',dealOptions(['collect','Collect $9'],['already-paid','Previously paid'],['not-required-confirmed','Confirmed not required']))+dealField('Insurance carrier','insuranceCompany')+dealField('Insurance policy #','insurancePolicy')+(d.titleOrigin==='out-of-state'||String(d.reconstructed)==='true'?'<p class="info alert">Manual VIN inspection: verify requirement and who may inspect. Do not pre-certify.</p>':'')+(d.titleOrigin==='out-of-state'?'<p class="info alert">Secure odometer disclosure: check original title and complete Form 403 by hand where applicable.</p>':''))+
dealNMVTISSection()+
dealCard('Pricing and fees',dealField('Vehicle selling price','price','number')+dealField('Document processing fee ($50 standard; negotiable)','docFee','number')+dealField('Dealer submits DMV paperwork','dealerSubmits','checkbox')+dealField('Fee method','feeMode','text',dealOptions(['auto','Automated ordinary used passenger fees'],['manual','Verified manual DMV quote']))+(d.feeMode==='manual'?dealField('Title fee','manualDmv.title','number')+dealField('State registration / renewal (exclude county)','manualDmv.registration','number')+dealField('County registration fee','manualDmv.county','number')+dealField('New plates / plate transfer (per registration action)','manualDmv.plates','number')+dealField('Late title fee','manualDmv.late','number')+dealField('Replacement fee','manualDmv.replacement','number')+dealField('VIN inspection','manualDmv.vin','number')+dealField('Trip permit','manualDmv.permit','number')+dealField('Other DMV fees','manualDmv.other','number')+dealField('Other fee category (if applicable)','manualDmv.otherCategory','text',dealFeeCategories)+dealField('Manual fee reason and source','manualDmv.reason'):dealField('Additional DMV fees / permit','additionalDmvFee','number')+dealField('Additional fee description','additionalDmvReason')+dealField('Additional fee category (if applicable)','additionalDmvCategory','text',dealFeeCategories))+dealField('Cash down / paid','downPayment','number')+dealField('Trade allowance','tradeAllowance','number')+dealField('Trade payoff','tradePayoff','number'))+
dealCard('Trade-in (if applicable)',dealField('Year','trade.year')+dealField('Make','trade.make')+dealField('Model / type','trade.model')+dealField('VIN','trade.vin')+dealField('Odometer','trade.mileage')+dealField('Plate / state','trade.plate')+dealField('Color','trade.color')+dealField('Title brand','trade.brand')+dealField('Lienholder','trade.lienholder'))+
dealCard('Payment and terms',dealField('Payment method','financing','text',dealOptions(['cash','Cash / balance due'],['outside','Outside finance'],['in-house','In-house financing']))+(d.financing==='in-house'?'<p class="info">Lienholder: Dales Auto Sales LLC · DA7974</p>'+dealField('Annual interest rate (%)','apr','number')+dealField('Agreed payment amount ($)','bhphDraft.paymentAmount','number')+'<label class="field"><span>Number of installments (calculated)</span><input id="bhph-installment-count" readonly value="'+esc(typeof bhphCalculatedCount==='function'?bhphCalculatedCount():'')+'" placeholder="Calculated automatically"></label>'+dealField('Payment frequency','cadence','text',dealOptions('weekly','biweekly','semimonthly','monthly'))+dealField('First payment due','firstDue','date')+'<p class="muted">Finance terms are estimates pending verified disclosures and an approved contract.</p>':d.financing==='outside'?dealField('Lender legal name','lienholder.name')+dealField('Lender full mailing address','lienholder.address')+dealField('Lender telephone','lienholder.phone'):''))+
dealCard('Condition and terms',dealField('Vehicle condition','condition','text',dealOptions('Runs','Non-running','Project / repair vehicle','Tow / trailer required'))+dealField('Warranty (must match Buyers Guide)','warranty','text',dealOptions('AS IS - NO DEALER WARRANTY','Implied warranties only','Warranty / policy attached'))+dealField('Known defects, title issues, agreed repairs or special agreements','notes','textarea')+dealRepresentativeField())+
(typeof dealBHPHSection==='function'?dealBHPHSection():'')+
(typeof dealTrainingDispositionSection==='function'?dealTrainingDispositionSection():'')+
'<section class="card"><h2>Calculated deal totals</h2><div id="deal-summary">'+dealSummary()+'</div><p class="muted"><a href="https://www.oregon.gov/odot/dmv/pages/fees/vehicle.aspx" target="_blank" rel="noopener">Check official DMV fees</a>. Confirm fees before printing and signing.</p><div class="inline"><button class="primary" data-deal-action="save" '+(dealBusy?'disabled':'')+'>Save private draft</button></div></section>'+
'<section class="card"><h2>Deal paperwork</h2><div class="inline"><button class="primary" data-deal-action="print-packet" '+(dealBusy?'disabled':'')+'>Print all paperwork</button><button data-deal-action="packet" '+(dealBusy?'disabled':'')+'>View / download packet</button></div><p class="muted">Prints the purchase order, '+(d.dealerSubmits?'Oregon 226, ':'')+(d.financing==='in-house'?'draft finance agreement and installment schedule, ':'')+'and vehicle history paperwork. Review the printer dialog once.</p><details><summary>Individual documents</summary><div class="inline"><button data-deal-action="po" '+(dealBusy?'disabled':'')+'>View / print purchase order</button>'+(d.financing==='in-house'?'<button data-deal-action="contract" '+(dealBusy?'disabled':'')+'>View / print finance contract</button>':'')+'<button data-deal-action="226" '+(dealBusy?'disabled':'')+'>View / print Oregon 226</button></div></details><details><summary>Sample forms (unverified VIN)</summary><div class="inline"><button data-deal-action="sample" '+(dealBusy?'disabled':'')+'>Sample purchase order</button><button data-deal-action="226-sample" '+(dealBusy?'disabled':'')+'>Sample Oregon 226</button><button data-deal-action="print-sample-packet" '+(dealBusy?'disabled':'')+'>Print sample packet</button></div></details><p class="muted">Finance contract is an unsigned draft pending verified disclosures and approved terms. Form 226 remains editable; VIN inspection, odometer certifications and signatures must be completed manually.</p></section>';
}
function dealsPage(){if(identity?.role!=='manager')return header()+'<main class="dash"><section class="card"><h1>Deal management</h1><p>Manager access required.</p></section></main>';
return header()+'<main class="dash inventory-admin"><div class="heading"><div><h1>Deal management</h1><p class="muted">Private customer and vehicle paperwork</p></div><a class="navlink" href="/staff/inventory/">Inventory</a></div>'+(dealMessage?'<div role="status" class="info '+(dealError?'alert':'')+'">'+esc(dealMessage)+'</div>':'')+invNotice()+(!dealCurrent&&typeof dealAccountsTabs==='function'?dealAccountsTabs():'')+(dealCurrent?dealEditor():typeof dealAccountsIsOpen==='function'&&dealAccountsIsOpen()?dealAccountsScreen():'<section class="card"><div class="inline between"><h2>Deal intake</h2><button data-deal-action="refresh">Refresh</button></div>'+(invLoading?'<p>Loading…</p>':invDeals.length?invDeals.map(row=>'<div class="inventory-row"><div><h3>'+esc(listingTitle(row.vehicle))+'</h3><p class="muted">Stock '+esc(row.vehicle?.stock||'—')+' · '+esc(listingPrice(row.advertised_price))+'</p></div><button class="primary" data-deal-action="open" data-id="'+esc(row.id)+'" '+(dealBusy?'disabled':'')+'>Open deal</button></div>').join(''):'<p>No deals. Mark a vehicle sold in Inventory to send it here.</p>')+'</section>')+'</main>'}
async function dealOpen(id){if(dealBusy||identity?.role!=='manager')return;let row=invDeals.find(x=>x.id===id);const epoch=authEpoch;dealBusy=true;dealMessage='';render();try{if(!row){const res=await sb.from('dales_deal_intake').select('id,vehicle,advertised_price').eq('id',id).maybeSingle();if(res.error)throw res.error;if(epoch!==authEpoch)return;if(!res.data)throw Error('Deal not found. Refresh the account lookup.');row=res.data}const {data,error}=await sb.from('dales_deal_details').select('payload,revision').eq('deal_id',id).maybeSingle();if(error)throw error;if(epoch!==authEpoch)return;dealMPGRequest++;dealMPGOptions=[];dealMPGNotice='';dealCurrent=row;dealPayload=data?.payload||dealDefaults(row);if(dealPayload.vehicle)dealPayload.vehicle.bodyStyle=dealNormalizeBodyStyle(dealPayload.vehicle.bodyStyle);dealRevision=data?.revision??null;dealDirty=dealApplyRepresentative(dealPayload);window.scrollTo(0,0)}catch(e){if(epoch===authEpoch){dealError=true;dealMessage='Unable to load private deal: '+e.message}}finally{if(epoch===authEpoch){dealBusy=false;render();if(dealPayload&&typeof DalesDealMPG!=='undefined'&&!dealPayload.mpgVerified&&(dealPayload.mpg===''||dealPayload.mpg==null))void dealLookupMPG()}}}
async function dealSave(){const epoch=authEpoch;dealApplyRepresentative(dealPayload);if(dealPayload.financing==='in-house'&&typeof bhphCalculatedCount==='function')dealPayload.count=bhphCalculatedCount();const data=structuredClone(dealPayload),id=dealCurrent.id;let q=dealRevision===null?sb.from('dales_deal_details').insert({deal_id:id,payload:data}):sb.from('dales_deal_details').update({payload:data,revision:dealRevision+1,updated_at:new Date().toISOString()}).eq('deal_id',id).eq('revision',dealRevision);const res=await q.select('revision').maybeSingle();if(epoch!==authEpoch)throw Error('Session changed');if(res.error)throw res.error;if(!res.data)throw Error('Deal changed on another device. Reopen it before saving.');dealRevision=res.data.revision;dealDirty=false;dealMessage='Private deal saved.'}
async function dealDownload(action,{preview=false,collect=false}={}){
 const sample=action==='sample'||action==='226-sample',is226=action==='226'||action==='226-sample',contract=action==='contract';
 if(dealPayload?.trainingReversal&&!sample)throw Error('This deal is canceled. Use the cancellation record instead.');
 const d=structuredClone(dealPayload),{fees,totals,payment}=dealResults();dealApplyRepresentative(d);d.vehicle.bodyStyle=dealBodyStyleCode(d.vehicle);
 if(!d.owner.name||!d.owner.address.street||!d.owner.address.city||!d.owner.address.state||!d.owner.address.zip)throw Error('Complete purchaser name and address.');
 if(!d.vehicle.year||!d.vehicle.make||!d.vehicle.model)throw Error('Verify vehicle year, make and model.');
 if(!sample&&!contract&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(String(d.vehicle.vin||'').toUpperCase()))throw Error('Verify full 17-character VIN, or open the sample forms.');
 if(!['oregon','out-of-state'].includes(d.titleOrigin)||!['true','false'].includes(String(d.reconstructed))||!['title-only','valid-plates','new-plates','renew','transfer-valid','transfer-renew'].includes(d.registration))throw Error('Confirm title origin, reconstructed status and registration action.');
 if(d.vehicleAddress?.county&&(!d.vehicleAddress.street||!d.vehicleAddress.city||!d.vehicleAddress.state||!d.vehicleAddress.zip))throw Error('Complete the alternate vehicle address.');
 if(Number(d.docFee)>0&&!d.dealerSubmits)throw Error('A document fee requires dealer submission.');
 if(d.financing==='in-house'&&!d.firstDue)throw Error('Enter first payment due date.');
 if(!collect&&!sample&&!contract&&d.financing==='cash'&&totals.amountDue>0&&!confirm('This cash order still shows a balance due. Continue?'))return;
 const epoch=authEpoch;let bytes,file,title;
 if(is226){
  if(!d.dealerSubmits)throw Error('Confirm dealer submission before generating dealer Form 226.');
  if(!sample&&(!d.vehicle.bodyStyle||!d.owner.id||!d.owner.dob))throw Error('Complete body style, purchaser ID and birth date for DMV.');
  if(!sample&&d.additionalOwners?.[0]?.name&&(!d.additionalOwners[0].id||!d.additionalOwners[0].dob))throw Error('Complete co-owner ID and birth date.');
  const r=await fetch('/staff/assets/226fill.pdf',{cache:'force-cache'});if(!r.ok)throw Error('Official DMV template unavailable.');
  bytes=await DalesForm226.fill(PDFLib,await r.arrayBuffer(),{...d,reconstructed:String(d.reconstructed)==='true',dealerPhone:'5416799996'},{sample,feeBreakdown:DalesDealCalculations.form226Fees(fees)});file=sample?'Oregon-226-SAMPLE.pdf':'Oregon-226.pdf';title=sample?'Sample Oregon 226':'Oregon 226';
 }else if(contract){
  if(d.financing!=='in-house')throw Error('Select in-house financing to prepare a finance contract.');
  const terms=d.bhphTestAccount?.terms||bhphTerms(d,totals.amountDue),p=DalesBHPHPlan.project(terms);
  if(Math.round(totals.amountDue*100)!==p.principalCents||d.date!==terms.contractDate)throw Error('Saved account terms differ from the current sale itemization or date. Reconcile the deal before generating its contract.');
  bytes=await DalesDealDocuments.contract(PDFLib,await dealFetchLogo(),d,totals,terms,p);file='Dales-Retail-Installment-Contract-Draft.pdf';title='Retail installment contract (draft)';
 }else{
  if(!d.condition||!d.warranty)throw Error('Select condition and matching Buyers Guide warranty status.');
  const r=await fetch('/staff/assets/dales-print-logo.png');if(!r.ok)throw Error('Purchase order logo unavailable.');
  bytes=await DalesPurchaseOrder.generate(PDFLib,await r.arrayBuffer(),d,fees,totals,payment,{sample});file=sample?'Dales-SAMPLE-Purchase-Order.pdf':'Dales-Purchase-Order.pdf';title=sample?'Sample purchase order':'Vehicle purchase order';
 }
 if(epoch!==authEpoch)return;
 if(collect)return {bytes,file,title,flatten:is226};
 if(preview&&typeof dealShowPDF==='function')dealShowPDF(bytes,file,title);else{const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
 dealMessage=contract?'Draft contract prepared for review.':sample?'Sample form generated; not for DMV submission or execution.':'PDF generated. Review paperwork before signing.';
}
const dealNMVTISBucket='dales-nmvtis-reports';
function dealNMVTISSection(){
 const d=dealPayload,n=d.nmvtis||{},required=(n.status||'required')==='required',report=n.report,validReport=report&&report.vin===String(d.vehicle?.vin||'').trim().toUpperCase();
 return '<section class="card"><h2>Vehicle history / NMVTIS</h2><p class="muted">Obtain the report before the retail sale, verify the title, disclose any value-affecting findings and keep a copy. Dales also provides the report to the customer.</p><div class="grid two">'+dealField('Vehicle record search','nmvtis.status','text',dealOptions(['required','Required — VinAudit'],['exempt','Documented exception']))+(required?dealField('Report date','nmvtis.reportDate','date')+dealField('Title information verified against report','nmvtis.titleVerified','checkbox')+dealField('Report findings','nmvtis.findings','text',dealOptions(['none','No value-affecting irregularities found'],['disclosed','Irregularities — record written disclosure']))+(n.findings==='disclosed'?dealField('Findings disclosed to buyer','nmvtis.details','textarea'):''):' '+dealField('Exception','nmvtis.exemption','text',dealOptions('Salvage title / certificate of destruction','Non-motorized vehicle','Vehicle type not reported to NMVTIS','Other rule-based title-brand exception'))+dealField('Exception reason / evidence','nmvtis.details','textarea'))+'</div>'+(required?'<div class="inline"><a class="navlink" href="https://www.vinaudit.com/" target="_blank" rel="noopener">Open VinAudit</a><label class="field"><span>Attach actual report PDF <span class="deal-required-mark">*</span></span><input id="deal-nmvtis-upload" aria-required="true" type="file" accept="application/pdf,.pdf" '+(dealBusy?'disabled':'')+'></label>'+ (validReport?'<button data-deal-action="view-nmvtis" '+(dealBusy?'disabled':'')+'>View retained report</button>':'')+'</div><p class="muted">'+(validReport?'Report retained: '+esc(report.filename)+' · '+esc(report.uploadedBy||'Staff'):'No report attached for this VIN. Obtain it from VinAudit and attach the PDF.')+'</p>':'')+'</section>';
}
function dealValidateNMVTIS(d){
 const n=d.nmvtis||{},vin=String(d.vehicle?.vin||'').trim().toUpperCase();
 if(!n.report||n.report.vin!==vin)throw Error('Attach the actual VinAudit report for this vehicle VIN before printing official paperwork.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(n.reportDate||'')||n.reportDate>d.date||n.reportDate>dealDate())throw Error('Enter the valid report date on or before the sale date.');
 if(n.titleVerified!==true)throw Error('Verify title information against the report.');
 if(!['none','disclosed'].includes(n.findings))throw Error('Record the vehicle history findings.');
 if(n.findings==='disclosed'&&!n.details?.trim())throw Error('Record the findings disclosed to the customer.');
}
async function dealFetchNMVTIS(d){
 const r=d.nmvtis?.report,path=r?.path;
 if(!path||!path.startsWith(String(dealCurrent.id)+'/'))throw Error('No retained report for this deal.');
 const {data,error}=await sb.storage.from(dealNMVTISBucket).download(path);if(error||!data)throw Error('Unable to retrieve retained vehicle history report.');
 return new Uint8Array(await data.arrayBuffer());
}
async function dealAttachNMVTIS(file){
 if(!file||dealBusy||identity?.role!=='manager'||!dealPayload)return;
 const d=dealPayload,vin=String(d.vehicle?.vin||'').trim().toUpperCase(),epoch=authEpoch;
 if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){dealError=true;dealMessage='Enter and verify the vehicle VIN before attaching a report.';render();return}
 if(file.size>15728640||!file.size||!(/\.pdf$/i.test(file.name)||file.type==='application/pdf')){dealError=true;dealMessage='Choose a PDF report under 15 MB.';render();return}
 if(!confirm('Confirm this is the actual VinAudit report for VIN '+vin+'. The original will be retained in the private deal record.'))return;
 dealBusy=true;dealError=false;dealMessage='Attaching vehicle history report…';render();const original=d.nmvtis?structuredClone(d.nmvtis):null;
 try{
  const bytes=await file.arrayBuffer(),pdf=await PDFLib.PDFDocument.load(bytes);if(!pdf.getPageCount()||pdf.getPageCount()>80)throw Error('Report must contain 1–80 pages.');
  if(epoch!==authEpoch||d!==dealPayload)return;
  const path=String(dealCurrent.id)+'/'+crypto.randomUUID()+'.pdf',blob=new Blob([bytes],{type:'application/pdf'});
  const result=await sb.storage.from(dealNMVTISBucket).upload(path,blob,{contentType:'application/pdf',upsert:false});if(result.error)throw result.error;
  if(epoch!==authEpoch||d!==dealPayload)return;
  d.nmvtis={...d.nmvtis,status:'required',provider:'VinAudit',reportDate:d.nmvtis?.report?'':d.nmvtis?.reportDate||'',titleVerified:false,findings:'',report:{path,vin,filename:String(file.name).slice(0,160),uploadedBy:dealSignedInRep(),uploadedById:identity.id,uploadedAt:new Date().toISOString()},previous:[...(d.nmvtis?.previous||[]),...(d.nmvtis?.report?[d.nmvtis.report]:[])].slice(-30)};dealDirty=true;await dealSave();dealMessage='Vehicle history report retained. Complete title verification and findings.';
 }catch(e){if(epoch===authEpoch&&d===dealPayload){if(original)d.nmvtis=original;else delete d.nmvtis;dealError=true;dealMessage='Report attachment failed: '+e.message}}
 finally{if(epoch===authEpoch){dealBusy=false;render()}}
}
function dealMPGPanel(){
 const d=dealPayload||{},source=d.mpgSource,options=dealMPGOptions;
 return '<div class="inline"><button data-deal-action="lookup-mpg" '+(dealBusy?'disabled':'')+'>Look up combined MPG</button><a href="https://www.fueleconomy.gov/" target="_blank" rel="noopener">FuelEconomy.gov</a></div>'+(source?'<small class="muted">EPA rating: '+esc(source.label)+' (vehicle '+esc(source.id)+').</small>':'')+(dealMPGNotice?'<p class="muted" role="status">'+esc(dealMPGNotice)+'</p>':'')+(options.length>1||options.length===1&&!source?'<label class="field"><span>Match vehicle configuration</span><select id="deal-mpg-choice"><option value="">Select exact configuration</option>'+options.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.label+' — '+(o.mpg==null?'Electric':o.mpg+' MPG'))+'</option>').join('')+'</select></label><button data-deal-action="use-mpg" '+(dealBusy?'disabled':'')+'>Use selected rating</button>':'');
}
function dealMPGRefresh(){
 const panel=document.getElementById('deal-mpg-panel');if(panel)panel.innerHTML=dealMPGPanel();
 for(const key of ['mpg','mpgVerified','fuel']){const el=app.querySelector?.('[data-deal-field="'+key+'"]');if(el){if(el.type==='checkbox')el.checked=!!dealPayload[key];else el.value=dealPayload[key]??''}}
 dealRefreshRequired();const summary=document.getElementById('deal-summary');if(summary)summary.innerHTML=dealSummary();if(typeof dealBHPHRefresh==='function')dealBHPHRefresh();
}
function dealUseMPG(row){
 if(!row||!dealPayload)return;
 dealSet('fuel',row.fuel);dealSet('mpg',row.mpg==null?'':String(row.mpg));
 dealSet('mpgVerified',!['plug-in-hybrid','other'].includes(row.fuel));dealSet('mpgSource',{id:row.id,label:row.label,vehicleKey:DalesDealMPG.key(dealPayload.vehicle)});
 dealMPGNotice=dealPayload.mpgVerified?'EPA combined rating populated. Confirm vehicle details before signing.':'Rating populated; verify the manufacturer’s combined gasoline MPG before using it for DMV fees.';dealMPGOptions=[];dealMPGRefresh();
}
async function dealLookupMPG({manual=false}={}){
 if(typeof DalesDealMPG==='undefined'||!dealPayload)return;
 const d=dealPayload,id=++dealMPGRequest,epoch=authEpoch,vehicle=structuredClone(d.vehicle),key=DalesDealMPG.key(vehicle),fuel=d.fuel,mpg=d.mpg,verified=d.mpgVerified;
 if(!vehicle.year||!vehicle.make||!vehicle.model)return;
 dealMPGNotice='Looking up EPA combined fuel economy…';dealMPGOptions=[];if(typeof document!=='undefined')dealMPGRefresh();
 const valid=()=>epoch===authEpoch&&dealPayload===d&&id===dealMPGRequest&&key===DalesDealMPG.key(d.vehicle)&&fuel===d.fuel&&mpg===d.mpg&&verified===d.mpgVerified;
 try{const rows=await DalesDealMPG.lookup(vehicle,fuel);if(!valid())return;dealMPGOptions=rows;
  const automatic=DalesDealMPG.automatic(rows);
  if(automatic&&(manual||(!d.mpgVerified&&(d.mpg===''||d.mpg==null)))){dealUseMPG(rows.length>1?{...automatic,label:'All '+rows.length+' matching EPA configurations share this rating'}:automatic);return}
  dealMPGNotice=rows.length?'Select the exact vehicle configuration, or leave your verified manual entry.':'No reliable EPA match. Enter the verified manufacturer combined MPG manually.';
 }catch(e){if(!valid())return;dealMPGNotice='EPA lookup unavailable. Enter the verified manufacturer combined MPG manually.'}
 if(valid())dealMPGRefresh();
}
function dealMissingRequired(sample=false){
 const missing=[];for(const el of app.querySelectorAll('[data-deal-field]')){const key=el.dataset.dealField;if(sample&&key.startsWith('nmvtis.'))continue;if(!dealRequirement(key))continue;const value=dealValue(key);if(value===''||value==null||(el.type==='checkbox'&&value!==true)){const label=el.closest('label')?.querySelector('span')?.textContent?.replace(/\s*\*\s*$/,'').trim()||key;missing.push({key,label})}}return missing;
}
async function dealPacket(print,forceSample=false){
 if(dealPayload.trainingReversal)throw Error('This deal is canceled. Use the cancellation record instead.');
 const sample=forceSample||!/^[A-HJ-NPR-Z0-9]{17}$/.test(String(dealPayload.vehicle?.vin||'').toUpperCase());
 const missing=dealMissingRequired(sample);if(missing.length){dealRequiredFocus=missing[0].key;throw Error('Complete required fields: '+missing.map(x=>x.label).join(', ')+'.')}
 const epoch=authEpoch,d=dealPayload;
 if(!sample&&((d.nmvtis?.status||'required')==='required'))dealValidateNMVTIS(d);
 const {totals}=dealResults();if(d.financing==='cash'&&totals.amountDue>0&&!confirm('This cash order shows a balance due. Continue?'))return;
 const actions=[sample?'sample':'po',...(d.dealerSubmits?[sample?'226-sample':'226']:[]),...(d.financing==='in-house'?['contract']:[])],parts=[];
 for(const action of actions){const part=await dealDownload(action,{collect:true});if(!part||epoch!==authEpoch)return;parts.push(part)}
 const nmvtis=d.nmvtis||{status:'required'};
 if(!sample){
  if(nmvtis.status==='required'){dealValidateNMVTIS(d);const report=await dealFetchNMVTIS(d);if(epoch!==authEpoch)return;parts.push({bytes:await DalesDealDocuments.nmvtis(PDFLib,await dealFetchLogo(),d,nmvtis,false)});parts.push({bytes:report,sanitize:true})}
  else if(nmvtis.status==='exempt'){if(!nmvtis.exemption||!nmvtis.details?.trim())throw Error('Record the vehicle-history exception and reason.');parts.push({bytes:await DalesDealDocuments.nmvtis(PDFLib,await dealFetchLogo(),d,nmvtis,false)})}else throw Error('Confirm vehicle history report requirement.');
 }else parts.push({bytes:await DalesDealDocuments.nmvtis(PDFLib,await dealFetchLogo(),d,{status:'required'},true)});
 const bytes=await dealMergePDFs(parts);if(epoch!==authEpoch)return;
 if(dealDirty||dealRevision===null)await dealSave();if(epoch!==authEpoch)return;
 const file=sample?'Dales-Deal-Packet-SAMPLE.pdf':'Dales-Deal-Packet.pdf',title=sample?'Deal paperwork (sample DMV forms)':'Deal paperwork';
 if(print){const sent=await dealPrintPDF(bytes,file,title,epoch);if(epoch===authEpoch)dealMessage=sent?'Print dialog opened for the complete deal packet.':'Print preview opened. Use Open / print or Download PDF.'}else{dealShowPDF(bytes,file,title);dealMessage='Complete deal packet prepared.'}
}
let dealRequiredFocus='';
app.addEventListener('input',e=>{if(view!=='deals'||identity?.role!=='manager'||!dealPayload||dealBusy)return;const el=e.target.closest('[data-deal-field]');if(!el)return;const k=el.dataset.dealField,previous=dealValue(k);dealSet(k,el.type==='checkbox'?el.checked:el.value);if(previous!==dealValue(k)&&(['vehicle.year','vehicle.make','vehicle.model','vehicle.vin','fuel','mpg'].includes(k))){dealMPGRequest++;dealMPGOptions=[];dealMPGNotice='';if(k==='mpg'||k==='fuel'||k.startsWith('vehicle.')){if(dealPayload.mpgSource)delete dealPayload.mpgSource;if(k!=='mpg'&&k!=='fuel'){dealPayload.mpg=''}dealPayload.mpgVerified=false;const v=app.querySelector?.('[data-deal-field="mpgVerified"]');if(v)v.checked=false;const m=app.querySelector?.('[data-deal-field="mpg"]');if(m)m.value=dealPayload.mpg??'';const panel=document.getElementById('deal-mpg-panel');if(panel)panel.innerHTML=dealMPGPanel()}}dealRefreshRequired();const summary=document.getElementById('deal-summary');if(summary)summary.innerHTML=dealSummary();if(typeof dealBHPHRefresh==='function')dealBHPHRefresh()});
app.addEventListener('change',e=>{if(view!=='deals'||!dealPayload||dealBusy)return;if(e.target.id==='deal-nmvtis-upload'){void dealAttachNMVTIS(e.target.files?.[0]);return}const key=e.target.dataset.dealField;if(['vehicle.bodyStyle','nmvtis.status','nmvtis.findings','financing','feeMode','titleOrigin','reconstructed','cadence','fuel','dealerSubmits'].includes(key))render();if(['vehicle.year','vehicle.make','vehicle.model','vehicle.vin','fuel'].includes(key)&&!dealPayload.mpgVerified&&(dealPayload.mpg===''||dealPayload.mpg==null))void dealLookupMPG()});
app.addEventListener('click',async e=>{const b=e.target.closest('[data-deal-action]');if(!b||view!=='deals'||identity?.role!=='manager'||dealBusy)return;const a=b.dataset.dealAction;if(a==='refresh'){await loadInventory();return}if(a==='open'){await dealOpen(b.dataset.id);return}if(a==='back'){if(dealDirty&&!confirm('Discard unsaved deal changes?'))return;const fromAccounts=typeof dealAccountsIsOpen==='function'&&dealAccountsIsOpen();const q=fromAccounts?dealDirectory.query:'',f=fromAccounts?dealDirectory.filter:'all';dealReset();if(fromAccounts)await dealAccountsEnter(q,f);else render();return}if(!dealPayload)return;if(a==='lookup-mpg'){await dealLookupMPG({manual:true});return}if(a==='use-mpg'){const id=document.getElementById('deal-mpg-choice')?.value;const row=dealMPGOptions.find(o=>o.id===id);if(row)dealUseMPG(row);return}const epoch=authEpoch;dealBusy=true;dealError=false;dealMessage='';render();try{if(a==='save')await dealSave();else if(a==='print-packet'||a==='packet'||a==='print-sample-packet')await dealPacket(a!=='packet',a==='print-sample-packet');else if(a==='view-nmvtis'){const bytes=await dealFetchNMVTIS(dealPayload);if(epoch===authEpoch)dealShowPDF(bytes,'VinAudit-NMVTIS-Report.pdf','Retained vehicle history report')}else if(a==='sample'||a==='226-sample')await dealDownload(a,{preview:true});else if(['po','226','contract'].includes(a)){if(a!=='contract'&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(String(dealPayload.vehicle?.vin||'').toUpperCase())){if(confirm('The VIN is not valid for official paperwork. View a sample copy instead?'))await dealDownload(a==='po'?'sample':'226-sample',{preview:true});}else{if(dealDirty||dealRevision===null)await dealSave();await dealDownload(a,{preview:true})}}}catch(e){if(epoch===authEpoch){dealError=true;dealMessage=e.message||'Deal operation failed.'}}finally{if(epoch===authEpoch){dealBusy=false;render();if(dealRequiredFocus){const field=app.querySelector?.('[data-deal-field="'+dealRequiredFocus+'"]');dealRequiredFocus='';field?.focus?.();field?.scrollIntoView?.({block:'center'})}}}});
window.addEventListener('beforeunload',e=>{if(dealDirty||dealBusy){e.preventDefault();e.returnValue=''}});
