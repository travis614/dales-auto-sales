import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const origin='https://dealsatdales.com';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const photoName=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jpg$/i;
const vin=/^[A-HJ-NPR-Z0-9]{17}$/;
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const json=s=>JSON.stringify(s).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
const title=v=>[v.year,v.make,v.model,v.trim].filter(Boolean).join(' ');
const money=n=>Number(n).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const mileage=n=>Number(n).toLocaleString('en-US')+' miles';
const hasMiles=n=>n!==''&&n!=null&&/^\d+$/.test(String(n));
const url=d=>origin+'/inventory/vehicle/'+d.id+'/';
const photoUrl=(d,n)=>origin+'/inventory/images/'+d.id+'/'+n;
const keys=['year','make','model','trim','vin','stock','mileage','engine','drive','trans','power','color'];
export function sanitize(row){
 if(!uuid.test(row.id)||!row.vehicle?.year||!row.vehicle?.make||!row.vehicle?.model||!Number.isFinite(Number(row.price))||Number(row.price)<=0)throw Error('Invalid published record');
 return {id:row.id,vehicle:Object.fromEntries(keys.map(k=>[k,String(row.vehicle[k]??'')])),price:Number(row.price),headline:String(row.headline??''),description:String(row.description??''),features:String(row.features??''),guarantee:String(row.guarantee??''),photos:[...new Set((row.photos??[]).filter(n=>photoName.test(n)))],published_at:row.published_at};
}
export function schema(d){
 const v=d.vehicle;
 return {'@context':'https://schema.org','@type':['Product','Car'],name:title(v),url:url(d),description:d.description||title(v),image:d.photos.map(n=>photoUrl(d,n)),brand:{'@type':'Brand',name:v.make},model:v.model,vehicleModelDate:v.year,...(v.trim?{vehicleConfiguration:v.trim}:{}),...(vin.test(v.vin.toUpperCase())?{vehicleIdentificationNumber:v.vin.toUpperCase()}:{}),...(v.stock?{sku:v.stock}:{}),...(hasMiles(v.mileage)?{mileageFromOdometer:{'@type':'QuantitativeValue',value:Number(v.mileage),unitCode:'SMI'}}:{}),...(v.color?{color:v.color}:{}),...(v.trans?{vehicleTransmission:v.trans}:{}),offers:{'@type':'Offer',url:url(d),price:d.price.toFixed(2),priceCurrency:'USD',availability:'https://schema.org/InStock',itemCondition:'https://schema.org/UsedCondition',seller:{'@type':'AutoDealer',name:'Dales Auto Sales, LLC',url:origin,telephone:'+1-541-679-9996'}}};
}
const specs=v=>[['Condition','Used'],['Year',v.year],['Make',v.make],['Model',v.model],['Trim',v.trim],['Mileage',hasMiles(v.mileage)?mileage(v.mileage):'Contact dealer'],['Engine',v.engine],['Drive',v.drive],['Transmission',v.trans],['Powertrain',v.power],['Exterior color',v.color],['Stock number',v.stock],['VIN',v.vin]].filter(x=>x[1]);
export function detail(d,template){
 const v=d.vehicle,t=title(v),desc=(t+' for sale in Roseburg, Oregon. '+money(d.price)+'. '+(hasMiles(v.mileage)?mileage(v.mileage)+'. ':'')+d.description).slice(0,160);
 const images=d.photos.map((n,i)=>'<img '+(i?'loading="lazy" ':'')+'class="main-photo" src="'+escape(photoUrl(d,n))+'" alt="'+escape(t+' photo '+(i+1))+'">').join('');
 const body='<a class="back-link" href="/inventory/">← All vehicles</a><div class="detail-top"><div><h1>'+escape(t)+'</h1><p class="listing-info">Used vehicle · Roseburg, Oregon</p></div><div class="price">'+escape(money(d.price))+'</div></div><div class="detail-grid"><section class="gallery" aria-label="Vehicle photos">'+(images||'<p>Photos currently unavailable.</p>')+'</section><section class="detail-panel"><h2>'+escape(d.headline||t)+'</h2><p>'+escape(d.description)+'</p><ul class="feature-list">'+d.features.split(/\r?\n/).filter(Boolean).map(f=>'<li>'+escape(f)+'</li>').join('')+'</ul>'+(d.guarantee?'<p><strong>Guarantee / warranty:</strong> '+escape(d.guarantee)+'</p>':'')+'<dl class="detail-specs">'+specs(v).map(([k,val])=>'<div><dt>'+escape(k)+'</dt><dd>'+escape(val)+'</dd></div>').join('')+'</dl><div class="contact-buttons"><a href="tel:+15416799996">Call 541-679-9996</a></div><p class="dealer-note">Available at time of publication. Contact Dales Auto Sales to confirm current availability and sale terms.</p></section></div>';
 return template.replace(/<title>[^<]*<\/title>/,()=>'<title>'+escape(t+' | Used Vehicle for Sale in Roseburg, OR | Dales Auto Sales')+'</title>').replace(/<meta name="description"[^>]*>/,()=>'<meta name="description" content="'+escape(desc)+'">').replace('</head>',()=>'<link rel="canonical" href="'+url(d)+'"><meta name="robots" content="index,follow"><meta property="og:title" content="'+escape(t)+'"><meta property="og:description" content="'+escape(desc)+'"><meta property="og:url" content="'+url(d)+'">'+(d.photos[0]?'<meta property="og:image" content="'+photoUrl(d,d.photos[0])+'">':'')+'<script type="application/ld+json" id="vehicle-schema">'+json(schema(d))+'</script></head>').replace('data-page="vehicle"','data-page="vehicle" data-static-id="'+d.id+'"').replace(/<main class="inventory-main" id="catalog">[\s\S]*?<\/main>/,()=>'<main class="inventory-main" id="catalog">'+body+'</main>');
}
export function catalog(rows,template){
 const links=rows.map(d=>'<a class="listing-card" href="'+url(d)+'">'+(d.photos[0]?'<img class="listing-img" loading="lazy" src="'+photoUrl(d,d.photos[0])+'" alt="'+escape(title(d.vehicle))+'">':'<div class="photo-empty">Photo unavailable</div>')+'<div class="listing-body"><h2>'+escape(title(d.vehicle))+'</h2><div class="price">'+money(d.price)+'</div><p>'+escape(hasMiles(d.vehicle.mileage)?mileage(d.vehicle.mileage):'Contact dealer for mileage')+'</p><span class="listing-link">View vehicle details</span></div></a>').join('');
 return template.replace(/<p role="status">Loading vehicles…<\/p><noscript>[\s\S]*?<\/noscript>/,()=>'<div class="catalog-grid">'+links+'</div>'+(rows.length?'':'<p>No vehicles currently listed. Please call for incoming inventory.</p>')).replace('data-page="catalog"','data-page="catalog" data-static-catalog="true"');
}
export const sitemap=rows=>'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+[origin+'/',origin+'/inventory/'].map(u=>'  <url><loc>'+u+'</loc></url>').concat(rows.map(d=>'  <url><loc>'+url(d)+'</loc>'+(!isNaN(Date.parse(d.published_at))?'<lastmod>'+new Date(d.published_at).toISOString()+'</lastmod>':'')+'</url>')).join('\n')+'\n</urlset>\n';
export function feed(rows,storeCode=''){
 const fields=['id','vin','title','brand','model','year','condition','mileage','price','availability','image_link','link','store_code','vehicle_fulfillment'];
 const lines=rows.filter(d=>vin.test(d.vehicle.vin.toUpperCase())&&hasMiles(d.vehicle.mileage)&&d.photos.length&&/^\d{4}$/.test(d.vehicle.year)).map(d=>[d.id,d.vehicle.vin.toUpperCase(),title(d.vehicle),d.vehicle.make,d.vehicle.model,d.vehicle.year,'used',d.vehicle.mileage+' miles',d.price.toFixed(2)+' USD','in stock',photoUrl(d,d.photos[0]),url(d),storeCode,'in_store']);
 return [fields,...lines].map(r=>r.map(s=>String(s).replace(/[\t\r\n]/g,' ')).join('\t')).join('\n')+'\n';
}
export const validJPEG=bytes=>!!bytes&&bytes.length>=4&&bytes.length<=8388608&&bytes[0]===255&&bytes[1]===216;
export function inventoryFingerprint(rows,sourceVersion,storeCode=''){
 return createHash('sha256').update(JSON.stringify({sourceVersion,storeCode,rows:rows.map(sanitize)})).digest('hex');
}
// Only already-public, immutable UUID-named sale photos may be reused.
// Never request inspection, customer or draft files from the public website.
export function photoFingerprint(rows){
 const paths=rows.map(sanitize).flatMap(d=>d.photos.map(n=>d.id+'/'+n)).sort();
 return createHash('sha256').update(JSON.stringify(paths)).digest('hex');
}
export async function publicPhoto(id,n,{download,fetcher=fetch,cacheDir,stats={reused:0,downloaded:0,cached:0}}){
 if(!uuid.test(id)||!photoName.test(n))throw Error('Invalid public photo path');
 const cachePath=cacheDir&&path.join(cacheDir,id,n);
 if(cachePath){try{const bytes=await fs.readFile(cachePath);if(validJPEG(bytes)){stats.cached=(stats.cached||0)+1;return bytes}}catch{}}
 async function remember(bytes){
  if(cachePath){await fs.mkdir(path.dirname(cachePath),{recursive:true});await fs.writeFile(cachePath,bytes)}
  return bytes;
 }
 try{
  const r=await fetcher(origin+'/inventory/images/'+id+'/'+n,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(r.ok&&/^image\/jpeg(?:;|$)/i.test(r.headers.get('content-type')||'')&&Number(r.headers.get('content-length')||0)<=8388608){
   const bytes=Buffer.from(await r.arrayBuffer());
   if(validJPEG(bytes)){stats.reused++;return await remember(bytes)}
  }
 }catch{/* Missing or inaccessible previous deployment: read from the public API instead. */}
 const bytes=await download(id,n);
 if(!validJPEG(bytes))throw Error('Not a valid JPEG');
 stats.downloaded++;return await remember(bytes);
}
export async function prunePhotoCache(cacheDir,rows){
 const allowed=new Set(rows.map(sanitize).flatMap(d=>d.photos.map(n=>d.id+'/'+n)));
 await fs.mkdir(cacheDir,{recursive:true});
 for(const dir of await fs.readdir(cacheDir,{withFileTypes:true})){
  const folder=path.join(cacheDir,dir.name);
  if(!dir.isDirectory()||!uuid.test(dir.name)){await fs.rm(folder,{recursive:true,force:true});continue}
  for(const file of await fs.readdir(folder,{withFileTypes:true})){
   if(!file.isFile()||!allowed.has(dir.name+'/'+file.name))await fs.rm(path.join(folder,file.name),{recursive:true,force:true});
  }
  if(!(await fs.readdir(folder)).length)await fs.rmdir(folder);
 }
}
export async function alreadyPublished(fingerprint,{fetcher=fetch,nonce=Date.now()}={}){
 try{
  const r=await fetcher(origin+'/inventory/deployment-version.json?check='+encodeURIComponent(nonce),{cache:'no-store',headers:{'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)return false;
  const version=await r.json();
  return version.complete===true&&version.fingerprint===fingerprint;
 }catch{return false}
}
export async function renderSite(rows,{out,photo,storeCode='',root='.'}){
 const detailTemplate=await fs.readFile(path.join(root,'inventory/vehicle/index.html'),'utf8');
 const catalogTemplate=await fs.readFile(path.join(root,'inventory/index.html'),'utf8');
 const clean=rows.map(sanitize);
 await fs.mkdir(path.join(out,'inventory/vehicle'),{recursive:true});
 let next=0;
 async function worker(){
 for(let i;(i=next++)<clean.length;){
  const d=clean[i],valid=[];
  for(const n of d.photos){try{const bytes=await photo(d.id,n);if(!validJPEG(bytes))throw Error('Not a valid JPEG');const dest=path.join(out,'inventory/images',d.id,n);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes);valid.push(n)}catch{console.warn('Published photo unavailable: '+d.id+'/'+n)}}
  d.photos=valid;
  const dest=path.join(out,'inventory/vehicle',d.id,'index.html');await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,detail(d,detailTemplate));
 }}
 await Promise.all(Array.from({length:Math.min(clean.length,6)},()=>worker()));
 await fs.writeFile(path.join(out,'inventory/index.html'),catalog(clean,catalogTemplate));
 await fs.writeFile(path.join(out,'inventory/published.js'),'window.DALES_PUBLISHED='+json(Object.fromEntries(clean.map(d=>[d.id,d.photos])))+';\n');
 await fs.writeFile(path.join(out,'sitemap.xml'),sitemap(clean));
 if(storeCode)await fs.writeFile(path.join(out,'vehicle-feed.tsv'),feed(clean,storeCode));
 console.log('Generated '+clean.length+' public vehicle pages.');
 return clean;
}
async function main(){
 const raw=await fs.readFile('staff/config.js','utf8');
 const config=JSON.parse(raw.match(/window\.DALES_CONFIG\s*=\s*(\{[^;]+\})/)[1]);
 if(!config.key.startsWith('sb_publishable_'))throw Error('Only the public publishable key is allowed');
 const headers={apikey:config.key};
 async function get(endpoint,options={}){const r=await fetch(config.url+endpoint,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Public API request failed: '+r.status);return r;}
 const prepare=process.argv[2]==='--prepare',manifest=process.env.DALES_PUBLIC_MANIFEST||'.public-manifest.json',cacheDir=process.env.DALES_PUBLIC_PHOTO_CACHE;
 let rows;
 if(!prepare&&process.env.DALES_PUBLIC_MANIFEST){rows=JSON.parse(await fs.readFile(manifest,'utf8'))}
 else{
  rows=[];
  for(let offset=0;;offset+=100){const data=await (await get('/rest/v1/dales_public_inventory?select=id,vehicle,price,headline,description,features,guarantee,photos,published_at&order=published_at.desc,id.asc&limit=100&offset='+offset)).json();rows.push(...data);if(data.length<100)break;}
  rows=rows.map(sanitize);
 }
 const out=process.argv[2]||'_site',storeCode=process.env.DALES_MERCHANT_STORE_CODE||'';
 const fingerprint=inventoryFingerprint(rows,process.env.GITHUB_SHA||'local',storeCode);
 async function output(key,value){if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,key+'='+value+'\n')}
 if(prepare){
  let marker=null;
  if(process.env.DALES_DEPLOYMENT_MARKER)try{marker=JSON.parse(await fs.readFile(process.env.DALES_DEPLOYMENT_MARKER,'utf8'))}catch{}
  if(process.env.GITHUB_EVENT_NAME==='schedule'&&((marker?.complete===true&&marker.fingerprint===fingerprint)||await alreadyPublished(fingerprint))){
   console.log('No public inventory or site changes; skipping image downloads and deployment.');
   await output('changed',false);return;
  }
  await fs.writeFile(manifest,JSON.stringify(rows));
  await output('changed',true);await output('photo_hash',photoFingerprint(rows));return;
 }
 if(cacheDir)await prunePhotoCache(cacheDir,rows);
 const stats={reused:0,downloaded:0,cached:0};
 const download=async(id,n)=>{
  const legacy=await (await get('/rest/v1/dales_legacy_sale_photos?select=jpeg_base64&inventory_id=eq.'+id+'&file_name=eq.'+n)).json();
  if(legacy.length)return Buffer.from(legacy[0].jpeg_base64,'base64');
  const signed=await (await get('/storage/v1/object/sign/dales-sale-photos/'+id+'/'+n,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:120})})).json();
  if(typeof signed.signedURL!=='string'||!signed.signedURL.startsWith('/object/sign/'))throw Error('Invalid signed photo URL');
  return Buffer.from(await (await get('/storage/v1'+signed.signedURL)).arrayBuffer());
 };
 const clean=await renderSite(rows,{out,storeCode,photo:(id,n)=>publicPhoto(id,n,{download,stats,cacheDir})});
 const complete=clean.every((d,i)=>d.photos.length===sanitize(rows[i]).photos.length);
 await fs.writeFile(path.join(out,'inventory/deployment-version.json'),JSON.stringify({fingerprint,complete})+'\n');
 console.log('Public photos reused from cache: '+stats.cached+'; reused from website: '+stats.reused+'; downloaded from Supabase: '+stats.downloaded+'.');
 if(!complete)console.warn('Some published photos unavailable; next scheduled check will retry.');
 await output('complete',complete);await output('fingerprint',fingerprint);
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)await main();
