/* Branded original purchase order based on Dales supplied paper form. PDF is generated
   entirely in the manager's browser. It is a buyer's order, not a credit contract. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DalesPurchaseOrder=api})(globalThis,function(){
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
const tidy=v=>String(v??'').replace(/[\r\n]+/g,' ').trim();
const addr=a=>[a?.street,a?.city,a?.state,a?.zip].filter(Boolean).join(', ');
async function generate(lib,logo,d,fees,t,payment){
 const pdf=await lib.PDFDocument.create(),reg=await pdf.embedFont(lib.StandardFonts.Helvetica),bold=await pdf.embedFont(lib.StandardFonts.HelveticaBold),img=await pdf.embedPng(logo);
 const ink=lib.rgb(.13,.15,.18),soft=lib.rgb(.32,.35,.39),blue=lib.rgb(.11,.25,.39),line=lib.rgb(.79,.81,.84),white=lib.rgb(1,1,1);let page=pdf.addPage([612,792]),y=758;
 const safe=(v)=>tidy(v).replace(/[\u2013\u2014]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"');
 function text(v,x,yy,size=9,font=reg,color=ink){const s=safe(v);try{page.drawText(s,{x,y:yy,size,font,color})}catch{throw Error('Purchase order contains a character not supported by the PDF font. Review the entry.')} }
 function wraps(v,w,size=9,font=reg){const s=safe(v),words=s.split(/\s+/),out=[];let row='';for(let word of words){while(font.widthOfTextAtSize(word,size)>w){let i=1;while(i<word.length&&font.widthOfTextAtSize(word.slice(0,i+1),size)<=w)i++;if(row){out.push(row);row=''}out.push(word.slice(0,i));word=word.slice(i)}const n=row?row+' '+word:word;if(font.widthOfTextAtSize(n,size)>w&&row){out.push(row);row=word}else row=n}if(row)out.push(row);return out}
 function ensure(h){if(y-h<42){page=pdf.addPage([612,792]);y=758;text('DALES AUTO SALES LLC  |  VEHICLE PURCHASE ORDER (CONTINUED)',32,y,10,bold,blue);y-=22}}
 function p(v,size=9,font=reg){let a=wraps(v,548,size,font);ensure(a.length*(size+3)+3);for(const l of a){text(l,32,y,size,font);y-=size+3}y-=4}
 function section(v){ensure(30);page.drawRectangle({x:32,y:y-15,width:548,height:18,color:blue});text(v,39,y-10,9,bold,white);y-=26}
 function pair(l,a,r,b){const ll=wraps(l+': '+(a||'-'),260),rr=wraps(r+': '+(b||'-'),260);const h=Math.max(ll.length,rr.length)*12;ensure(h);ll.forEach((s,i)=>text(s,36,y-i*12));rr.forEach((s,i)=>text(s,312,y-i*12));y-=h+3}
 function price(l,v){ensure(15);const val=money(v);text(l,36,y,9);text(val,576-reg.widthOfTextAtSize(val,9),y);page.drawLine({start:{x:36,y:y-5},end:{x:576,y:y-5},color:line,thickness:.35});y-=14}
 const i=img.scaleToFit(115,55);page.drawImage(img,{x:32,y:704,width:i.width,height:i.height});text('VEHICLE PURCHASE ORDER',161,752,17,bold,blue);text('DALES AUTO SALES, LLC',161,734,11,bold);text('3872 Old Hwy 99 S | Roseburg, OR 97471 | 541-679-9996',161,720,9,reg,soft);text('Sale date: '+d.date,161,706,9);y=690;
 section('PURCHASER');pair('Purchaser',d.owner.name,'Co-purchaser',d.additionalOwners?.[0]?.name);p('Address: '+addr(d.owner.address));pair('Phone',d.owner.phone,'Email',d.owner.email);
 section('VEHICLE PURCHASED');pair('Year / make / model',[d.vehicle.year,d.vehicle.make,d.vehicle.model].filter(Boolean).join(' '),'Body / color',[d.vehicle.bodyStyle,d.vehicle.color].filter(Boolean).join(' / '));pair('VIN',d.vehicle.vin,'Odometer',d.vehicle.mileage);pair('Stock #',d.vehicle.stock,'Plate / title brand',[d.presentOregonPlate,d.titleOrigin==='out-of-state'?'Out of state':'Oregon',String(d.reconstructed)==='true'?'Reconstructed':'',d.titleBrand].filter(Boolean).join(' / '));
 if(t.tradeAllowance||t.tradePayoff||d.trade?.vin){section('TRADE-IN');pair('Year / make / model',[d.trade.year,d.trade.make,d.trade.model].filter(Boolean).join(' '),'VIN',d.trade.vin);pair('Mileage / plate',[d.trade.mileage,d.trade.plate].filter(Boolean).join(' / '),'Color / title brand',[d.trade.color,d.trade.brand].filter(Boolean).join(' / '));p('Lienholder: '+(d.trade.lienholder||'-'))}
 section('PURCHASE PRICE AND CHARGES');price('Vehicle selling price',t.price);for(const i of fees.items)if(i.amount!==0)price(i.label,i.amount);price('Document processing fee (optional / negotiable)',t.documentFee);price('Total cash price',t.totalBeforeCredits);price('Cash down payment / paid',-t.downPayment);if(t.tradeAllowance||t.tradePayoff){price('Trade allowance',-t.tradeAllowance);price('Trade payoff',t.tradePayoff)}price('BALANCE DUE',t.amountDue);
 section('PAYMENT TERMS');p('Payment method: '+({'cash':'Cash / balance due','outside':'Outside financing','in-house':'In-house financing'}[d.financing]||d.financing));
 if(payment){pair('Estimated amount financed',money(t.amountDue),'Entered annual rate',d.apr+'%');pair('Installments / frequency',d.count+' '+d.cadence,'Estimated regular payment',money(payment.regularPayment));pair('First due date',d.firstDue,'Estimated final payment',money(payment.finalPayment));pair('Estimated finance charge',money(payment.estimatedFinanceCharge),'Estimated total payments',money(payment.totalPayments));p('Proposed payment terms only. Separate signed retail installment documents and required disclosures apply. Actual dates, charges, and legal APR must be verified.',8)}
 if(d.financing==='outside')p('Proposed lender: '+(d.lienholder?.name||'-'));
 section('VEHICLE CONDITION / SPECIAL AGREEMENTS');p('Condition: '+d.condition+' | Warranty: '+d.warranty,9,bold);p(d.notes||'No additional written agreements entered.');
 if(d.warranty==='AS IS - NO DEALER WARRANTY')p('As-is sale, where legally permitted. The buyer assumes responsibility for repairs unless agreed otherwise in writing. Statutory rights and any written warranty remain unaffected.',8);
 p('The information you see on the window form for this vehicle is part of this contract. Information on the window form overrides any contrary provisions in the contract of sale.',8,bold);
 p('The document processing fee is separately disclosed and negotiable. An eligible buyer may submit paperwork without this fee. Trade-in ownership and disclosed liens and title brands must be verified. All special agreements must be written.',8);
 ensure(75);text('Purchaser signature: ________________________',36,y);text('Co-purchaser: ___________________________',312,y);y-=24;text('Dealer representative: _____________________',36,y);text('Date: _________________________________',312,y);y-=18;p('Representative: '+(d.salesperson||'-')+'   |   Receipt of title (if delivered): _______________________',8);
 const pages=pdf.getPages();pages.forEach((pg,i)=>pg.drawText('Dales Auto Sales LLC  |  Purchase order  |  Page '+(i+1)+' of '+pages.length,{x:32,y:23,size:8,font:reg,color:soft}));return pdf.save();
}
return Object.freeze({generate});
});
