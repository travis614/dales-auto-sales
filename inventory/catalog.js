'use strict';
const catalogRoot=document.getElementById('catalog');
const e=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let catalogRows=[],catalogImages={},catalogDb=null;
const publicBucket='dales-sale-photos';
const published=window.DALES_PUBLISHED||{};
const detailPath=id=>Object.hasOwn(published,id)?'/inventory/vehicle/'+encodeURIComponent(id)+'/':'/inventory/vehicle/?id='+encodeURIComponent(id);
const indexedImage=(id,name)=>published[id]?.includes(name)?'/inventory/images/'+id+'/'+name:null;
function refreshSchema(d,list){
 const v=d.vehicle, meta=document.getElementById('vehicle-schema')||document.createElement('script');
 meta.id='vehicle-schema';meta.type='application/ld+json';
 const u='https://dealsatdales.com'+detailPath(d.id);
 const images=d.photos.map(n=>indexedImage(d.id,n)).filter(Boolean).map(p=>'https://dealsatdales.com'+p);
 const value={'@context':'https://schema.org','@type':['Product','Car'],name:listingTitle(v),url:u,description:d.description||listingTitle(v),brand:{'@type':'Brand',name:v.make},model:v.model,vehicleModelDate:v.year,offers:{'@type':'Offer',price:Number(d.price).toFixed(2),priceCurrency:'USD',availability:'https://schema.org/InStock',itemCondition:'https://schema.org/UsedCondition',url:u,seller:{'@type':'AutoDealer',name:'Dales Auto Sales, LLC'}}};
 if(images.length)value.image=images;else if(list.length)value.image=list.filter(x=>x.startsWith('https://'));
 if(/^[A-HJ-NPR-Z0-9]{17}$/i.test(v.vin||''))value.vehicleIdentificationNumber=v.vin.toUpperCase();
 if(v.stock)value.sku=v.stock;
 if(/^\d+$/.test(String(v.mileage??'')))value.mileageFromOdometer={'@type':'QuantitativeValue',value:Number(v.mileage),unitCode:'SMI'};
 meta.textContent=JSON.stringify(value);if(!meta.isConnected)document.head.appendChild(meta);
}
function contactLinks(){return '<div class="contact-buttons"><a href="tel:+15416799996">Call 541-679-9996</a><a class="secondary" href="https://www.facebook.com/share/1AF9kc7iMK/" target="_blank" rel="noopener noreferrer">Message on Facebook</a></div>'}
async function imagesFor(rows,all=false){
 const paths=rows.flatMap(d=>(all?d.photos:d.photos.slice(0,1)).map(n=>d.id+'/'+n));
 const map={};for(const p of paths){const [id,n]=p.split('/');const u=indexedImage(id,n);if(u)map[p]=u}
 // If a published static image exists, do not download its base64 original again.
 const missing=paths.filter(p=>!map[p]);
 for(let i=0;i<missing.length;i+=40){
  const batch=missing.slice(i,i+40),ids=[...new Set(batch.map(p=>p.split('/')[0]))],names=batch.map(p=>p.split('/')[1]);
  const {data,error}=await catalogDb.from('dales_legacy_sale_photos').select('inventory_id,file_name,jpeg_base64').in('inventory_id',ids).in('file_name',names);
  if(!error)for(const x of data||[]){const p=x.inventory_id+'/'+x.file_name;if(batch.includes(p)&&!map[p])map[p]='data:image/jpeg;base64,'+x.jpeg_base64}
 }
 const remaining=paths.filter(p=>!map[p]);for(let i=0;i<remaining.length;i+=80){const {data,error}=await catalogDb.storage.from(publicBucket).createSignedUrls(remaining.slice(i,i+80),600);if(error)continue;for(const x of data||[])if(x.path&&x.signedUrl)map[x.path]=x.signedUrl}return map;
}
function catalogLayout(){
 const makes=[...new Set(catalogRows.map(d=>d.vehicle.make).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 catalogRoot.innerHTML='<section class="intro"><h1>Vehicles for sale</h1><p>Browse our available vehicles in Roseburg, Oregon. Call or message us for details and availability.</p></section><div class="filters"><label>Search vehicles<input id="inventorySearch" type="search" placeholder="Year, make, model or stock number"></label><label>Make<select id="inventoryMake"><option value="">All makes</option>'+makes.map(m=>'<option>'+e(m)+'</option>').join('')+'</select></label><label>Sort by<select id="inventorySort"><option value="recent">Recently listed</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="mileage">Lowest mileage</option></select></label></div><div id="inventoryCount" class="catalog-count" role="status"></div><div id="inventoryResults"></div>';
 for(const id of ['inventorySearch','inventoryMake','inventorySort'])document.getElementById(id).addEventListener(id==='inventorySearch'?'input':'change',filterCatalog);
 filterCatalog();
}
function filterCatalog(){
 const query=document.getElementById('inventorySearch').value.trim().toLowerCase(),make=document.getElementById('inventoryMake').value,sort=document.getElementById('inventorySort').value;
 let rows=catalogRows.filter(d=>(!make||d.vehicle.make===make)&&(!query||[listingTitle(d.vehicle),d.vehicle.stock,d.vehicle.vin,d.vehicle.drive].join(' ').toLowerCase().includes(query)));
 if(sort==='low')rows.sort((a,b)=>Number(a.price)-Number(b.price));else if(sort==='high')rows.sort((a,b)=>Number(b.price)-Number(a.price));else if(sort==='mileage')rows.sort((a,b)=>Number(a.vehicle.mileage)-Number(b.vehicle.mileage));
 document.getElementById('inventoryCount').textContent=rows.length+' vehicle'+(rows.length===1?'':'s')+' available';
 document.getElementById('inventoryResults').innerHTML=rows.length?'<div class="catalog-grid">'+rows.map(d=>{const v=d.vehicle,url=catalogImages[d.id+'/'+d.photos[0]];return '<a class="listing-card" href="'+e(detailPath(d.id))+'">'+(url?'<img class="listing-img" loading="lazy" src="'+e(url)+'" alt="'+e(listingTitle(v))+'">':'<div class="photo-empty">Photo unavailable</div>')+'<div class="listing-body"><h2>'+e(listingTitle(v))+'</h2><div class="price">'+e(listingPrice(d.price))+'</div><div class="listing-info">'+e([v.mileage?listingMileage(v.mileage):'Mileage: contact dealer',v.drive,v.trans].filter(Boolean).join(' · '))+'</div>'+(v.stock?'<div class="listing-info">Stock # '+e(v.stock)+'</div>':'')+'<div class="listing-link">View vehicle details</div></div></a>'}).join('')+'</div>':'<section class="empty-state"><h2>'+(catalogRows.length?'No vehicles match your search':'Inventory is being updated')+'</h2><p>'+(catalogRows.length?'Try a different make or search term.':'Check back soon, or call us to ask about incoming vehicles.')+'</p><a href="tel:+15416799996">541-679-9996</a></section>';
}
function missingVehicleMeta(){let m=document.querySelector('meta[name="robots"]');if(!m){m=document.createElement('meta');m.name='robots';document.head.appendChild(m)}m.content='noindex,follow'}
function detailLayout(d,images){
 const canonical=document.querySelector('link[rel=canonical]')||document.createElement('link');canonical.rel='canonical';canonical.href='https://dealsatdales.com'+detailPath(d.id);if(!canonical.isConnected)document.head.appendChild(canonical);
 const description=document.querySelector('meta[name="description"]');if(description)description.content=(listingTitle(d.vehicle)+' for sale at Dales Auto Sales in Roseburg, Oregon. '+String(d.description||'')).slice(0,160);
 const v=d.vehicle,title=listingTitle(v);document.title=title+' | Dales Auto Sales';const list=d.photos.map(n=>images[d.id+'/'+n]).filter(Boolean);
 refreshSchema(d,list);
 const specs=[['Condition','Used'],['Year',v.year],['Mileage',v.mileage?listingMileage(v.mileage):'Contact dealer'],['Engine',v.engine],['Drive',v.drive],['Transmission',v.trans],['Powertrain',v.power],['Exterior color',v.color],['Stock number',v.stock],['VIN',v.vin]].filter(x=>x[1]);
 catalogRoot.innerHTML='<a class="back-link" href="/inventory/">← All vehicles</a><div class="detail-top"><div><h1>'+e(title)+'</h1><p class="listing-info">'+e(v.mileage?listingMileage(v.mileage):'Mileage: contact dealer')+(v.stock?' · Stock # '+e(v.stock):'')+'</p></div><div class="price">'+e(listingPrice(d.price))+'</div></div><div class="detail-grid"><section class="gallery" aria-label="Vehicle photos">'+(list.length?'<img id="mainPhoto" class="main-photo" src="'+e(list[0])+'" alt="'+e(title)+' photo 1"><div class="thumbs">'+list.map((u,i)=>'<button class="thumb '+(i===0?'active':'')+'" data-thumb="'+i+'" aria-label="View photo '+(i+1)+'"><img src="'+e(u)+'" alt=""></button>').join('')+'</div>':'<div class="photo-empty">Photos currently unavailable</div>')+'</section><section class="detail-panel"><h2>'+e(listingHeadline(d))+'</h2><p>'+e(d.description)+'</p>'+(listingFeatures(d.features).length?'<ul class="feature-list">'+listingFeatures(d.features).map(f=>'<li>'+e(f)+'</li>').join('')+'</ul>':'')+(d.guarantee?'<div><strong>Guarantee / warranty</strong><p>'+e(d.guarantee)+'</p></div>':'')+'<dl class="detail-specs">'+specs.map(([k,val])=>'<div><dt>'+e(k)+'</dt><dd>'+e(val)+'</dd></div>').join('')+'</dl>'+contactLinks()+'<p class="dealer-note">Dales Auto Sales, LLC · 3872 Old Hwy 99 South, Roseburg, OR. Contact us to confirm current availability and sale terms.</p></section></div>';
 catalogRoot.querySelectorAll('[data-thumb]').forEach(b=>b.addEventListener('click',()=>{const i=Number(b.dataset.thumb);document.getElementById('mainPhoto').src=list[i];document.getElementById('mainPhoto').alt=title+' photo '+(i+1);catalogRoot.querySelectorAll('[data-thumb]').forEach(x=>x.classList.toggle('active',x===b))}));
}
async function startCatalog(){
 try{
 const cfg=window.DALES_CONFIG;if(!cfg?.url||!cfg?.key||!window.supabase)throw Error('Inventory service unavailable');
 catalogDb=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const detail=document.body.dataset.page==='vehicle';
 if(detail){const id=document.body.dataset.staticId||new URLSearchParams(location.search).get('id');if(!id||!/^[0-9a-f-]{36}$/i.test(id)){missingVehicleMeta();throw Error('Vehicle not found');}const {data,error}=await catalogDb.from('dales_public_inventory').select('*').eq('id',id).maybeSingle();if(error)throw error;if(!data){missingVehicleMeta();document.getElementById('vehicle-schema')?.remove();catalogRoot.innerHTML='<section class="empty-state"><h2>This vehicle is no longer listed</h2><p>It may have sold or been removed.</p><a href="/inventory/">Browse available vehicles</a></section>';return}detailLayout(data,await imagesFor([data],true));
 }else{const {data,error}=await catalogDb.from('dales_public_inventory').select('*').order('published_at',{ascending:false});if(error)throw error;catalogRows=data||[];catalogImages=await imagesFor(catalogRows);catalogLayout()}
 }catch(err){if(document.body.dataset.staticId||document.body.dataset.staticCatalog){catalogRoot.insertAdjacentHTML('afterbegin','<p role="status">Live availability is temporarily unavailable. Call to confirm current prices and availability.</p>');return;}catalogRoot.innerHTML='<section class="empty-state"><h2>Inventory unavailable</h2><p>Call us for help or try again shortly.</p><a href="/inventory/">Return to inventory</a> · <a href="tel:+15416799996">541-679-9996</a></section>'}
}
startCatalog();
