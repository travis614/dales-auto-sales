/* Dales' established ad format, shared by public listing and staff copy tool. */
const listingKeys=['year','make','model','trim','vin','stock','mileage','engine','drive','trans','power','color'];
const listingTitle=v=>[v?.year,v?.make,v?.model,v?.trim].filter(Boolean).join(' ')||'Vehicle';
const listingPrice=n=>n===null||n===''||!Number.isFinite(Number(n))?'Price not set':Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:Number(n)%1?2:0,minimumFractionDigits:Number(n)%1?2:0});
const listingMileage=n=>n===null||n===''||!Number.isFinite(Number(n))?'Mileage not set':Number(n).toLocaleString('en-US')+' miles';
const listingFeatures=s=>String(s||'').split(/\r?\n/).map(x=>x.replace(/^[\s✅•-]+/u,'').trim()).filter(Boolean);
const listingHeadline=d=>String(d?.headline||'').trim()||[d?.vehicle?.make,d?.vehicle?.model].filter(Boolean).join(' ').toUpperCase()+(d?.vehicle?.mileage?' – '+listingMileage(d.vehicle.mileage).toUpperCase()+'!':'');
function listingAdText(d,link=''){
 const v=d.vehicle||{},title=listingTitle(v),tags=[v.make,v.model].filter(Boolean).map(x=>'#'+String(x).replace(/[^a-zA-Z0-9]/g,'')).filter(x=>x.length>1);
 return ['🔥🚘 '+listingHeadline(d)+' 🚘🔥','📍 NOW AVAILABLE AT DALES AUTO SALES!',title,'💰 ONLY '+listingPrice(d.price)+'!','🛣️ '+listingMileage(v.mileage),listingFeatures(d.features).map(x=>'✅ '+x).join('\n'),String(d.description||'').trim(),d.guarantee?'🛡️ '+d.guarantee:'','📍 Dales Auto Sales, LLC\n3872 Old Hwy 99 South, Roseburg, Oregon 97471\n☎️ 541-679-9996\n🌐 www.DealsAtDales.com\nMonday–Friday 9:30 AM–5 PM',link?'View this vehicle: '+link:'','Message us or call today!','Keeping Reliable Transportation Affordable – Since 2003!',['#DalesAutoSales',...tags,'#Roseburg','#UsedCars'].join(' ')].filter(Boolean).join('\n\n');
}
const listingUrl=id=>location.origin+'/inventory/vehicle/?id='+encodeURIComponent(id);
