/* FTC Buyers Guide, supplied 2017-format PDF pages 1 and 3, rendered as vector artwork.
   Coordinates are points on the original US Letter pages. No inspection details enter the window label. */
const buyersGuideDealer=Object.freeze({
 name:"Dales Auto Sales, LLC",
 address:"3872 Old Hwy 99 S, Roseburg, OR 97471",
 phone:"(541) 679-9996",
 complaints:"General Manager - (541) 679-9996"
});
const guideAssets=['/staff/assets/buyers-guide-front.svg','/staff/assets/buyers-guide-back.svg'];
const guideFieldBoxes={
 make:[75.682,131.726,122.525,18],
 model:[198.865,131.726,90.751,18],
 year:[290.608,131.726,90.751,18],
 vin:[382.66,131.726,154.967,18],
 stock:[415,60,123,15],
 name:[90,583.285,432,18],
 address:[90,607.805,432,18],
 phone:[90,633.317,198.751,18],
 email:[306.369,633.311,215.631,18],
 complaints:[90,658.431,432,18]
};
function guideValue(key,value){
 const [x,y,w,h]=guideFieldBoxes[key];
 const str=String(value??'').trim();
 const context=document.createElement('canvas').getContext('2d');
 let font=key==='stock'?11:['name','address','phone','email','complaints'].includes(key)?10:12;
 if(context){while(font>6&&((context.font=font+'pt Arial'),context.measureText(str).width>(w-4)*96/72))font-=.25;}
 return '<span class="guide-value" style="left:'+x+'pt;top:'+y+'pt;width:'+w+'pt;height:'+h+'pt;font-size:'+font+'pt">'+esc(str)+'</span>';
}
function guideMarkup(r){
 const v=r.v,d=buyersGuideDealer;
 return '<section class="buyers-guide-sheet" aria-label="FTC Buyers Guide front"><img class="guide-art" src="'+guideAssets[0]+'" alt="FTC Buyers Guide AS IS front">'+guideValue('make',v.make)+guideValue('model',v.model)+guideValue('year',v.year)+guideValue('vin',String(v.vin||'').toUpperCase())+guideValue('stock','Stock # '+v.stock)+'<span class="guide-as-is" aria-label="AS IS - NO DEALER WARRANTY checked">X</span></section>'+
 '<section class="buyers-guide-sheet" aria-label="FTC Buyers Guide back"><img class="guide-art" src="'+guideAssets[1]+'" alt="FTC Buyers Guide reverse">'+guideValue('name',d.name)+guideValue('address',d.address)+guideValue('phone',d.phone)+guideValue('email',v.guideEmail||'')+guideValue('complaints',d.complaints)+'</section>';
}
function guideReady(r){
 if(!r?.v)return false;
 const missing=[['stock','Stock number'],['year','Model year'],['make','Make'],['model','Model'],['vin','VIN']].filter(([k])=>!String(r.v[k]??'').trim()).map(([,label])=>label);
 if(missing.length){alert('Enter '+missing.join(', ')+' before printing the Buyers Guide. Inspection printing is still available.');return false;}
 if(!confirm('Confirm this vehicle is being offered AS IS - NO DEALER WARRANTY, with no other applicable warranty or service contract disclosure. The form must match the actual sale terms. If a warranty or guarantee applies, cancel and use the appropriate Buyers Guide. Print the two guide pages at actual size, preferably double-sided.'))return false;
 return true;
}
async function printGuideDocument(r,withReport=false){
 if(!guideReady(r))return;
 try{
  // Both vector forms must be loaded before printing; never print a blank template on a failed request.
  await Promise.all(guideAssets.map(src=>new Promise((resolve,reject)=>{const im=new Image();im.onload=resolve;im.onerror=()=>reject(Error('Could not load the official Buyers Guide template.'));im.src=src;})));
  if(withReport)await printReport(r,true);
  else{$('#print').innerHTML=guideMarkup(r);await printLoadedGuide();}
 }catch(e){alert(e.message||'Unable to print Buyers Guide. Please retry.');}
}

async function printLoadedGuide(){
 await Promise.all(Array.from(document.querySelectorAll('#print .guide-art'),im=>im.decode()));
 window.print();
}
