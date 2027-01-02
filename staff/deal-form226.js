/* Browser-local Oregon DMV form fill. Requires locally vendored PDFLib 1.17.1
   and the official blank Form 735-226, rev 4-26. No customer data sent to external services.
   Dealer fee amounts are completed; official certifications remain unsigned/unfilled. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DalesForm226=api;
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  const dealer=Object.freeze({name:'Dales Auto Sales LLC',address:'3872 Old Hwy 99 South, Roseburg, OR 97471',number:'DA7974'});
  function date(s){if(!s)return '';const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(!m||!Number.isFinite(Date.parse(s)))throw new Error('Use a valid date.');return m[2]+'/'+m[3]+'/'+m[1];}
  const city=a=>[a?.city,[a?.state,a?.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const phone=s=>{const n=String(s||'').replace(/\D/g,'');if(!n)return ['',''];if(n.length!==10)throw new Error('Enter a 10-digit telephone number.');return [n.slice(0,3),n.slice(3,6)+'-'+n.slice(6)];};
  async function fill(pdfLib, blankBytes, d,{sample=false,feeBreakdown}={}){
    if(!pdfLib?.PDFDocument)throw new Error('PDF form library unavailable.');
    if(!sample&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(String(d.vehicle?.vin||'').toUpperCase()))throw new Error('Verify full VIN before generating the title application.');
    if(!d.owner?.name||!d.owner?.address?.street||!d.owner?.address?.city||!d.owner?.address?.state||!d.owner?.address?.zip||(!sample&&!d.owner?.address?.county))throw new Error('Complete the primary owner name and residence address.');
    if(!['cash','outside','in-house'].includes(d.financing))throw new Error('Confirm financing and lienholder.');
    if(!['title-only','valid-plates','new-plates','renew','transfer-valid','transfer-renew'].includes(d.registration))throw new Error('Confirm registration choice.');
    if(d.financing==='outside'&&(!d.lienholder?.name||!d.lienholder?.address))throw new Error('Complete outside lender details.');
    const pdf=await pdfLib.PDFDocument.load(blankBytes), f=pdf.getForm();
    const t=(name,value)=>{if(value!==undefined&&value!==null&&String(value).trim())f.getTextField(name).setText(String(value).trim());};
    const check=(name)=>f.getCheckBox(name).check();
    const a=d.owner.address, m=d.owner.mailing, v=d.vehicle;
    if(!sample||/^[A-HJ-NPR-Z0-9]{17}$/.test(String(v.vin||'').toUpperCase()))t('vin',String(v.vin).toUpperCase());t('Oregon Title #',d.oregonTitleNumber);t('Present Oregon Plate #',d.presentOregonPlate);
    t('Year',v.year);t('Make',v.make);t('Style',v.bodyStyle);t('DEALER NUMBER',dealer.number);
    if(d.dealerSubmits===true){
      check('DEALER TRANS');
      if(!feeBreakdown)throw Error('Calculate the Form 226 dealer fee breakdown before printing.');
      // The official 4-26 PDF fee boxes have no AcroForm widgets. Draw the
      // calculated amounts inside their existing cells; keep other fields editable.
      const page=pdf.getPage(0),font=await pdf.embedFont(pdfLib.StandardFonts.Helvetica);
      const baselines={title:23,vin:47,late:70,registration:94,county:119,replacement:143,transfer:167,total:201};
      const amounts={...feeBreakdown.boxes,total:feeBreakdown.total};
      for(const [key,top] of Object.entries(baselines)){
        const n=amounts[key];
        if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid Form 226 fee amount.');
        if(!n&&key!=='total')continue;
        const val='$'+(n/100).toFixed(2);
        const size=Math.min(10,51/font.widthOfTextAtSize(val,1));
        page.drawText(val,{x:602-font.widthOfTextAtSize(val,size),y:792-top-2,size,font});
      }
      if(feeBreakdown.newPlates){
        const val='New plates included in REG/REN: $'+(feeBreakdown.newPlates/100).toFixed(2);
        page.drawText(val,{x:327,y:740,size:8,font});
      }
    }
    const fuelFields={gas:'GAS',diesel:'DIESEL',hybrid:'HYBRID','plug-in-hybrid':'PLUGIN_HYBRID',electric:'ELECTRIC',propane:'PROPANE','natural-gas':'NATURAL_GAS','flex-fuel':'FLEX_FUEL',other:'OTHER'};
    if(!fuelFields[d.fuel])throw new Error('Confirm DMV fuel type.');
    check(fuelFields[d.fuel]);if(d.fuel==='other')t('OTHER:',d.fuelDescription);
    if(d.fuel!=='electric'){const valid=d.mpgVerified===true&&d.mpg!==''&&d.mpg!=null&&Number.isInteger(Number(d.mpg))&&Number(d.mpg)>=0;if(!valid&&!sample)throw new Error('Verify combined MPG.');if(valid)t('MPG',d.mpg);}
    // Line 4 is a special certification used when the proper seller disclosure
    // is unavailable; ordinary sale mileage must not be written into it automatically.
    t('5 Name',d.owner.name);check('5 Owner');t('5 ODL',d.owner.id);t('5 DOB',date(d.owner.dob));
    t('6 Address',a.street);t('7 City',city(a));t('7 County',a.county);
    if(m?.street){t('6 Mailing Address',m.street);t('7 Mailing City',city(m));t('7 Mailing County',m.county);}
    const owners=(d.additionalOwners||[]).filter(x=>x.name);
    if(owners.length>2)throw new Error('More than three owners require manual supplemental paperwork.');
    owners.forEach((o,i)=>{const n=i+8;t(n+' Name',o.name);t(n+' ODL',o.id);t(n+' DOB',date(o.dob));});
    if(owners.length){if(d.survivorship==='yes')check('Owners Yes');else if(d.survivorship==='no')check('Owners No');else if(!sample)throw new Error('Confirm owners’ survivorship choice.');}
    if(d.vehicleAddress?.street){t('10 Vehicle Address',d.vehicleAddress.street);t('11 Vehicle City',city(d.vehicleAddress));t('Vehicle County',d.vehicleAddress.county);}
    check(d.registration==='title-only'?'Title Only':'Both');
    if(d.reconstructed===true)check('RECONSTRUCTED');
    const lien=d.financing==='in-house'?{...dealer,phone:d.dealerPhone}:d.financing==='outside'?d.lienholder:null;
    if(lien){t('13 Name',lien.name);t('14 Address',lien.address);const [ac,num]=phone(lien.phone);t('14 Area Code',ac);t('14 Phone #',num);}
    t('19 Company',d.insuranceCompany);t('19 Policy #',d.insurancePolicy);
    const [ac,num]=phone(d.owner.phone);t('20 Area Code',ac);t('20 Phone #',num);
    // Email_Address is part of the voluntary military benefit request on page 2,
    // not general contact information. Never populate it from customer email.
    // No signatures, odometer certification, VIN inspection initials, or official certification fields.
    // Keep editable AcroForm fields and avoid embedding any customer data in URLs.
    const names=pdf.catalog.get(pdfLib.PDFName.of('Names'));
    if(names){const dict=pdf.context.lookup(names);if(dict?.delete)dict.delete(pdfLib.PDFName.of('JavaScript'));}
    pdf.catalog.delete(pdfLib.PDFName.of('OpenAction'));
    // The official template has incomplete normal appearance dictionaries on checkboxes.
    for(const field of f.getFields())if(field instanceof pdfLib.PDFCheckBox)field.updateAppearances();
    f.updateFieldAppearances();
    if(sample){
      // A demonstration copy must never be mistaken for a DMV-ready application.
      const font=await pdf.embedFont(pdfLib.StandardFonts.HelveticaBold);
      for(const page of pdf.getPages()){
        const {width,height}=page.getSize();
        page.drawText('SAMPLE - NOT FOR SUBMISSION',{x:45,y:height*.48,size:30,font,color:pdfLib.rgb(.75,.12,.12),opacity:.24,rotate:pdfLib.degrees(27)});
      }
    }
    return pdf.save();
  }
  return Object.freeze({fill,dealer});
});
