function invDealAccess(){return typeof canProcessDeals==='function'?canProcessDeals():identity?.role==='manager'}
/* Private inventory editor — public listing is a separately published snapshot. */
let invRecords=[],invDrafts=[],invDeals=[],invEditing=null,invDirty=false,invLoading=false,invBusy=false,invMessage='',invError=false,invPhotos={},invLoaded=false,invLinkHandled=false;
const saleBucket='dales-sale-photos';
function inventoryReset(){if(typeof vhReset==='function')vhReset();if(typeof dealReset==='function')dealReset();invRecords=[];invDrafts=[];invDeals=[];invEditing=null;invDirty=false;invLoading=false;invBusy=false;invMessage='';invError=false;invPhotos={};invLoaded=false;invLinkHandled=false}
function invSource(id){return invRecords.find(r=>r.id===id)}
function invReady(r){return !!r&&r.status==='Completed'&&r.final?.decision==='Approved for retail sale'}
function vehicleFromInspection(r){return Object.fromEntries(listingKeys.map(k=>[k,String(r.v?.[k]??'')]))}
function invDraftFor(id){return invDrafts.find(d=>d.inspection_id===id)}
const invStatus=d=>d?.status==='published'?'Published':d?.status==='sold'?'Sold / deal queued':d?.status==='hidden'?'Hidden':d?'Draft':'Not started';
function invNotice(){return invMessage?'<div class="info '+(invError?'alert':'')+'" role="status">'+esc(invMessage)+'</div>':''}
function invSpec(label,key,value,type='text'){return '<div class="field"><label>'+esc(label)+'</label><input type="'+type+'" data-inv-field="vehicle.'+key+'" value="'+esc(value??'')+'" '+(invBusy||invEditing?.status==='sold'?'disabled ':'')+(type==='number'?'min="0" step="1"':'')+'></div>'}
function invText(label,key,value,rows){return '<div class="field wide"><label>'+esc(label)+'</label>'+(rows?'<textarea data-inv-field="'+key+'" rows="'+rows+'" '+(invBusy||invEditing?.status==='sold'?'disabled':'')+'>'+esc(value||'')+'</textarea>':'<input data-inv-field="'+key+'" value="'+esc(value||'')+'" '+(invBusy||invEditing?.status==='sold'?'disabled':'')+'>')+'</div>'}

/* VIN-backed ad suggestions. Keep private inspection data and unverified claims out of ads. */
const invClean=value=>{
 const s=String(value??'').trim();
 return /^(?:unknown|not (?:applicable|available|provided|reported)|n\/?a|none|null|0|other)$/i.test(s)?'':s;
};
const invVinValid=value=>/^[A-HJ-NPR-Z0-9]{17}$/.test(String(value??'').trim().toUpperCase());
function invDecodedSpecs(d){
 const clean=invClean, liters=Number(d.DisplacementL), cylinders=Number(d.EngineCylinders);
 const engine=[Number.isFinite(liters)&&liters>0?liters.toFixed(1)+'L':'',Number.isInteger(cylinders)&&cylinders>0?cylinders+'-cylinder':'',clean(d.EngineModel)].filter(Boolean).join(' ');
 const drive=clean(d.DriveType), trans=clean(d.TransmissionStyle), fuel=clean(d.FuelTypePrimary), electrification=clean(d.ElectrificationLevel);
 const power=/plug.in hybrid|PHEV/i.test(electrification)?'Plug-in hybrid':/hybrid|HEV/i.test(electrification)?'Hybrid':/battery electric|BEV/i.test(electrification)||/^electric$/i.test(fuel)?'Electric':fuel;
 return {year:clean(d.ModelYear),make:clean(d.Make),model:clean(d.Model),trim:clean(d.Trim),engine,
  drive:/4WD|4x4|four.wheel/i.test(drive)?'4WD':/AWD|all.wheel/i.test(drive)?'AWD':/FWD|front.wheel/i.test(drive)?'FWD':/RWD|rear.wheel/i.test(drive)?'RWD':drive,
  trans:/CVT|continuously/i.test(trans)?'CVT':/automatic/i.test(trans)?'Automatic':/manual/i.test(trans)?'Manual':trans,power};
}
function invFillAdFields(d,decoded={}){
 const v=d.vehicle, title=[v.year,v.make,v.model,v.trim].map(invClean).filter(Boolean).join(' ');
 let changed=false;
 const fill=(key,value)=>{if(!String(d[key]??'').trim()&&value){d[key]=value;changed=true}};
 if(invClean(v.make)&&invClean(v.model)){
  fill('headline',title.toUpperCase());
  fill('description','Check out this '+title+' at Dales Auto Sales in Roseburg, Oregon. Contact us for more information or to schedule a test drive.');
 }
 const features=[['Engine',v.engine],['Drivetrain',v.drive],['Transmission',v.trans],['Powertrain',v.power],['Body style',decoded.BodyClass]].map(([label,value])=>[label,invClean(value)]).filter(([,value])=>value).map(([label,value])=>label+': '+value);
 fill('features',features.join('\n'));
 return changed;
}
async function invPopulateAd(d,{automatic=false}={}){
 if(!d||d.status==='sold')return;
 return invRun(async()=>{
  const v=d.vehicle,vin=String(v.vin??'').trim().toUpperCase();
  if(!invVinValid(vin)){
   if(invFillAdFields(d))invDirty=true;
   invMessage=automatic?'Ad started from available check-in details. Enter a VIN to look up more specifications.':'Enter a valid 17-character VIN to decode. Any available vehicle details have been used to fill blank ad fields.';
   invError=!automatic;return;
  }
  let decoded={};
  invMessage='Decoding VIN and preparing ad…';render();
  try{
   const result=await fetchJSON('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/'+encodeURIComponent(vin)+'?format=json');
   if(invEditing!==d||view!=='inventory')return;
   const data=result.Results?.[0],specs=invDecodedSpecs(data||{});
   const codes=String(data?.ErrorCode??'').split(',').map(x=>x.trim()).filter(Boolean);
   if(!specs.make||!specs.model||!specs.year||codes.some(x=>x!=='0'))throw Error('VIN decoder returned an incomplete or flagged match.');
   const norm=value=>invClean(value).toLowerCase().replace(/[^a-z0-9]/g,'');
   const conflict=['year','make','model'].some(k=>norm(v[k])&&norm(v[k])!==norm(specs[k]));
   if(conflict)throw Error('VIN does not match the current year, make or model. Verify vehicle identification before using decoded details.');
   const differences=[];
   for(const [key,value] of Object.entries(specs)){
    if(!value)continue;
    if(!invClean(v[key])){v[key]=value;invDirty=true}
    else if(norm(v[key])!==norm(value)&&['trim','drive','trans','power'].includes(key))differences.push(key);
   }
   if(v.vin!==vin){v.vin=vin;invDirty=true}
   decoded=data;
   invMessage='VIN decoded. Blank ad fields populated; existing text and vehicle details were kept.'+(differences.length?' Review differences in '+differences.join(', ')+'.':' Review specifications before publishing.');
  }catch(e){
   if(invEditing!==d||view!=='inventory')return;
   invMessage=(e.message?.startsWith('VIN')?e.message:'VIN lookup unavailable.')+' Blank ad fields were filled from existing vehicle details where possible. You can edit the ad manually.';
   invError=true;
  }
  if(invFillAdFields(d,decoded))invDirty=true;
 });
}

/* One inventory row per check-in or saved vehicle. Imported stock keeps its source
   metadata, but uses the same inventory list, sale action and deal handoff. */
function invAvailableRows(){
 const byInspection=new Map(invDrafts.filter(d=>d.inspection_id).map(d=>[d.inspection_id,d]));
 const matched=new Set(),rows=[];
 for(const r of invRecords){const d=byInspection.get(r.id);if(d){matched.add(d.id);if(d.status==='sold')continue}rows.push({r,d})}
 for(const d of invDrafts)if(d.status!=='sold'&&!matched.has(d.id))rows.push({r:null,d});
 return rows;
}
function invSaleButton(r,d){
 if(!invDealAccess()||d?.status==='sold')return '';
 return '<button class="primary" data-inv="sell-vehicle" '+(d?'data-id="'+esc(d.id)+'"':'data-source="'+esc(r.id)+'"')+' '+(invBusy||invLoading?'disabled':'')+'>Sell Vehicle</button>';
}
function invInventoryRow({r,d}){
 const v=d?.vehicle||r?.v||{},ready=!!d?.legacy_source_id||invReady(r),label=d?.legacy_source_id?'Existing stock':ready?'Retail approved':r?'Reconditioning / awaiting approval':'Check-in unavailable';
 const detail=d?'data-id="'+esc(d.id)+'"':'data-source="'+esc(r.id)+'"';
 return '<div class="inventory-row"><div><h3>'+esc(listingTitle(v))+'</h3><p class="muted">Stock '+esc(v.stock||'—')+' · '+esc(listingMileage(v.mileage))+' · '+esc(listingPrice(d?.price))+'</p><div class="inline"><span class="pill '+(ready?'ok':'warn')+'">'+label+'</span><span class="pill">'+invStatus(d)+'</span></div></div><div class="inline">'+invSaleButton(r,d)+'<button data-inv="open-vehicle" '+detail+' '+(invBusy||invLoading?'disabled':'')+'>'+(d?'Edit vehicle / ad':'Prepare ad')+'</button>'+(d?.status==='published'?'<a class="navlink" href="'+esc(listingUrl(d.id))+'" target="_blank" rel="noopener">Live listing</a>':'')+'</div></div>';
}
function inventoryPage(){
 if(invEditing)return inventoryEditor();
 const available=invAvailableRows(),sold=invDrafts.filter(d=>d.status==='sold');
 return header()+'<main class="dash inventory-admin"><div class="heading"><div><h1>Inventory & ads</h1><p class="muted">Manage vehicles, listings and sales.</p></div><div class="inline"><a class="navlink" href="/inventory/" target="_blank" rel="noopener">Customer inventory</a><button data-inv="refresh" '+(invLoading?'disabled':'')+'>Refresh</button></div></div>'+invNotice()+
 '<div class="stats"><div class="stat"><small>In inventory</small><strong>'+available.length+'</strong></div><div class="stat"><small>Published</small><strong>'+available.filter(({d})=>d?.status==='published').length+'</strong></div><div class="stat"><small>Sold / deal handoff</small><strong>'+sold.length+'</strong></div></div>'+
 '<section class="card"><h2>Available inventory</h2>'+(invLoading?'<p class="muted">Loading central inventory…</p>':available.length?available.map(invInventoryRow).join(''):'<p class="muted">No available vehicles. Start a vehicle check-in to add stock.</p>')+'</section>'+
 '<section class="card"><h2>Sold vehicles & deal handoff</h2>'+(sold.length?sold.map(d=>{const deal=invDeals.find(x=>x.inventory_id===d.id);return '<div class="inventory-row"><div><h3>'+esc(listingTitle(d.vehicle))+'</h3><p class="muted">Stock '+esc(d.vehicle.stock||'—')+' · Advertised '+esc(listingPrice(d.price))+'</p><span class="pill ok">Deal intake queued</span></div><div class="inline">'+(invDealAccess()&&deal?'<a class="navlink" href="/staff/deals/?deal='+encodeURIComponent(deal.id)+'">Open deal</a>':'')+'<button data-inv="open-sold" data-id="'+esc(d.id)+'">View record</button></div></div>'}).join(''):'<p class="muted">Sold vehicles leave the public catalog and wait here for deal management.</p>')+'</section></main>';
}
function inventoryEditor(){
 const d=invEditing,v=d.vehicle,r=invSource(d.inspection_id),legacy=!!d.legacy_source_id,ready=legacy||invReady(r),sold=d.status==='sold',manager=identity?.role==='manager';
 const photoCards=d.photos.map((name,i)=>'<div class="sale-photo-card">'+(invPhotos[name]?'<img src="'+esc(invPhotos[name])+'" alt="Sale photo '+(i+1)+'">':'<div class="sale-photo-placeholder">Sale photo '+(i+1)+'</div>')+'<div class="inline">'+(i===0?'<span class="pill ok">Cover</span>':'')+(!sold?'<button data-inv="cover" data-index="'+i+'" '+(i===0||invBusy?'disabled':'')+'>Set cover</button><button data-inv="photo-remove" data-index="'+i+'" '+(invBusy?'disabled':'')+'>Remove</button>':'')+'</div></div>').join('');
 return header()+'<main class="dash inventory-admin"><div class="heading"><div><button data-inv="back" class="ghost">← Inventory</button><h1>'+esc(listingTitle(v))+'</h1><p class="muted">Stock '+esc(v.stock||'—')+' · '+invStatus(d)+(invDirty?' · Unsaved changes':'')+'</p></div><div class="inline"><span class="pill '+(ready?'ok':'warn')+'">'+(legacy?'Existing stock':ready?'Retail approved':'Not cleared for retail')+'</span>'+(d.status==='published'?'<a class="navlink" href="'+esc(listingUrl(d.id))+'" target="_blank" rel="noopener">Open live page</a>':'')+(invDealAccess()&&!sold?'<button class="primary" data-inv="sold" '+(invBusy?'disabled':'')+'>Sell Vehicle</button>':'')+'</div></div>'+invNotice()+legacySourceCard(d)+
 '<section class="card"><div class="inline between"><h2>Vehicle information</h2>'+(!sold&&r?'<button data-inv="sync-source" '+(invBusy?'disabled':'')+'>Refresh from check-in</button>':'')+'</div><div class="grid three">'+[['Year','year'],['Make','make'],['Model','model'],['Trim','trim'],['Stock #','stock'],['VIN','vin'],['Mileage','mileage'],['Engine','engine'],['Drivetrain','drive'],['Transmission','trans'],['Powertrain','power'],['Exterior color','color']].map(([l,k])=>invSpec(l,k,v[k],k==='mileage'||k==='year'?'number':'text')).join('')+'<div class="field"><label>Advertised asking price ($)</label><input data-inv-field="price" type="number" min="1" step=".01" value="'+esc(d.price??'')+'" '+(invBusy||sold||!manager?'disabled':'')+'></div></div></section>'+
 (typeof vhPanel==='function'?vhPanel():'')+'<section class="card"><div class="inline between"><h2>Advertisement</h2>'+(!sold?'<button data-inv="decode-ad" '+(invBusy?'disabled':'')+'>Decode VIN &amp; fill ad</button>':'')+'</div><p class="muted">New ads include available vehicle specifications in your Facebook format. Decode the VIN to fill blank ad fields; existing text is preserved. Verify specifications and add actual options, condition and warranty details manually.</p><div class="grid">'+invText('Headline (optional)','headline',d.headline)+invText('Features — one per line','features',d.features,4)+invText('Description','description',d.description,5)+invText('Guarantee / warranty disclosure (only if actually offered)','guarantee',d.guarantee)+'</div></section>'+
 '<section class="card"><div class="inline between"><h2>New sale photos</h2><span class="pill">'+d.photos.length+' / 40</span></div><p class="muted">Use imported Facebook sale photos or upload newly taken sales photos, not private inspection images. First photo is the cover. About five photos per vehicle is recommended; add more when useful. Web photos are resized for faster browsing.</p>'+(!sold?'<div class="inline"><button class="primary" data-inv="photos" '+(!d.id||invBusy?'disabled':'')+'>Upload sale photos</button><button data-inv="camera" '+(!d.id||invBusy?'disabled':'')+'>Take photo</button>'+(!d.id?'<span class="muted">Save draft first.</span>':'')+'</div><input id="inventoryPhotoFiles" type="file" hidden multiple accept="image/*"><input id="inventoryCamera" type="file" hidden accept="image/*" capture="environment">':'')+(photoCards?'<div class="sale-photo-grid">'+photoCards+'</div>':'<p class="muted">No sale photos yet.</p>')+'</section>'+
 '<section class="card"><div class="inline between"><h2>Facebook ad preview</h2><button data-inv="copy">Copy ad text</button></div><pre class="ad-preview" id="invAdPreview">'+esc(listingAdText(d,d.status==='published'?listingUrl(d.id):''))+'</pre></section>'+
 '<section class="card"><h2>Listing status</h2>'+(sold?'<p class="muted">Sold. The vehicle is off the public website and was transferred to pending deal intake. The advertised price is not the final sale price.</p>':'<p class="muted">Save changes privately, then a manager can publish. New auction vehicles require completed retail approval; legacy imports must be verified against lot availability. Published pages remain unchanged until republished. Google-ready pages and the sitemap update automatically during the next website build; Google indexing takes longer.</p><div class="inline"><button class="primary" data-inv="save" '+(invBusy?'disabled':'')+'>Save draft</button>'+(manager?'<button class="primary" data-inv="publish" '+(!ready||invBusy?'disabled':'')+'>'+(d.status==='published'?'Publish changes':'Publish to website')+'</button>'+(d.status==='published'?'<button data-inv="hide" '+(invBusy?'disabled':'')+'>Unpublish</button>':''):'')+'</div>')+'</section></main>';
}
async function loadInventory(){
 if(invLoading||!identity)return;invLoading=true;render();
 const epoch=authEpoch;
 try{
  const result=await api('/api/records');if(epoch!==authEpoch)return;invRecords=result.records.map(x=>x.record);
  const drafts=await portalPaged(()=>sb.from('dales_inventory_drafts').select('*').order('updated_at',{ascending:false}).order('id'));
  if(epoch!==authEpoch)return;invDrafts=drafts;
  if(invDealAccess()){const q=await sb.from('dales_deal_intake').select('*').order('created_at',{ascending:false});if(q.error)throw q.error;if(epoch!==authEpoch)return;invDeals=q.data||[]}
  invLoaded=true;
 }catch(e){if(epoch!==authEpoch)return;invError=true;invMessage=e.message||'Unable to load inventory'}finally{if(epoch===authEpoch){invLoading=false;render()}}
 if(epoch===authEpoch&&invLoaded&&view==='inventory'&&!invLinkHandled)await invOpenLink();
 if(epoch===authEpoch&&invLoaded&&view==='deals'&&invDealAccess()&&!invLinkHandled&&typeof dealOpen==='function'){
  const deal=new URLSearchParams(location.search).get('deal');invLinkHandled=true;
  if(deal&&invDeals.some(d=>d.id===deal)){history.replaceState(null,'',location.pathname);await dealOpen(deal)}
 }

}
async function invOpenLink(){
 invLinkHandled=true;
 const params=new URLSearchParams(location.search),source=params.get('inspection'),ad=params.get('ad'),handoff=params.get('handoff')==='1';
 if(!source&&!ad)return;
 const r=source?invSource(source):null,d=ad?invDrafts.find(x=>x.id===ad):invDraftFor(source);
 if((!r&&!d)||(handoff&&!d&&!isClosed(r))){invError=true;invMessage=handoff?'Complete and save the inspection before handing it off.':'Vehicle or ad not found.';render();return}
 await invOpenEditor(r,d,{handoff});
}
async function invOpenEditor(r,d,{handoff=false}={}){
 if(!d&&!r){invMessage='Vehicle or ad not found.';invError=true;render();return}
 invEditing=d?structuredClone(d):{inspection_id:r.id,vehicle:vehicleFromInspection(r),price:null,headline:'',description:'',features:'',guarantee:'',photos:[],status:'draft'};
 invDirty=false;invMessage='';invError=false;invPhotos={};render();window.scrollTo(0,0);
 if(d){await invRun(async()=>{await loadSaleImages();if(handoff)invMessage=d.status==='sold'?'This vehicle is already sold. Its ad record is read-only.':'Existing ad opened. Check-in handoff does not replace saved text or photos.'});return}
 const epoch=authEpoch;
 await invPopulateAd(invEditing,{automatic:true});
 if(handoff&&epoch===authEpoch&&view==='inventory'&&invEditing&&!invEditing.id){
  const decodeMessage=invMessage;
  await invRun(async()=>{
   try{await persistInventory()}
   catch(error){
    // Another staff member may have created the unique inspection-linked ad concurrently.
    if(error.code!=='23505')throw error;
    const existing=await sb.from('dales_inventory_drafts').select('*').eq('inspection_id',r.id).maybeSingle();
    if(existing.error||!existing.data)throw error;
    setInvRow(existing.data);await loadSaleImages();invMessage='An ad already exists for this inspection. Opened the saved ad without overwriting it.';return;
   }
   invMessage='Check-in handed off. Draft saved; add sale photos and edit the ad. '+decodeMessage;
  });
 }
}
async function loadSaleImages(){
 const d=invEditing;invPhotos={};if(!d?.id||!d.photos.length)return;
 const legacy=await sb.from('dales_legacy_sale_photos').select('file_name,jpeg_base64').eq('inventory_id',d.id);
 if(legacy.error)throw legacy.error;if(invEditing?.id!==d.id)return;
 for(const x of legacy.data||[])if(d.photos.includes(x.file_name))invPhotos[x.file_name]='data:image/jpeg;base64,'+x.jpeg_base64;
 const paths=d.photos.filter(n=>!invPhotos[n]).map(n=>d.id+'/'+n);if(!paths.length)return;
 const {data,error}=await sb.storage.from(saleBucket).createSignedUrls(paths,600);
 if(error)throw error;if(invEditing?.id!==d.id)return;
 for(const x of data||[])if(x.signedUrl&&x.path)invPhotos[x.path.split('/').pop()]=x.signedUrl;
}
function setInvRow(d){invEditing=structuredClone(d);const idx=invDrafts.findIndex(x=>x.id===d.id);if(idx<0)invDrafts.unshift(d);else invDrafts[idx]=d;invDirty=false}
async function persistInventory(){
 const d=invEditing,epoch=authEpoch;if(!d||d.status==='sold')throw Error('This sold listing is read-only.');
 const payload={vehicle:d.vehicle,price:d.price===''||d.price==null?null:Number(d.price),headline:d.headline||'',description:d.description||'',features:d.features||'',guarantee:d.guarantee||'',photos:d.photos};
 if(payload.price!==null&&(!Number.isFinite(payload.price)||payload.price<=0))throw Error('Enter a valid positive asking price.');
 const res=d.id?await sb.from('dales_inventory_drafts').update(payload).eq('id',d.id).eq('revision',d.revision).select().maybeSingle():await sb.from('dales_inventory_drafts').insert({...payload,inspection_id:d.inspection_id}).select().single();
 if(epoch!==authEpoch)throw Error('Session changed. Sign in again.');if(res.error)throw res.error;if(!res.data)throw Error('Another employee changed this ad. Return to inventory and reload before saving.');
 setInvRow(res.data);return res.data;
}
async function invRun(fn){
 if(invBusy||!identity)return;invBusy=true;invError=false;invMessage='';render();
 try{await fn()}catch(e){invMessage=e.message||'Inventory operation failed';invError=true}finally{invBusy=false;render()}
}
async function saleJpeg(file){
 if(!file.type.startsWith('image/')&&!/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name))throw Error('Select an image file.');
 if(file.size>30*1048576)throw Error('Original exceeds 30 MB.');
 let img;try{img=await createImageBitmap(file)}catch{const url=URL.createObjectURL(file);try{img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Image format cannot be decoded on this device. Use JPG or PNG.'));i.src=url})}finally{URL.revokeObjectURL(url)}}
 const scale=Math.min(1,1600/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);img.close?.();
 return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Could not prepare photo.')),'image/jpeg',.82));
}
async function uploadSaleFiles(files){
 if(!invEditing?.id||invEditing.status==='sold'||!files.length)return;
 await invRun(async()=>{const failures=[];let count=0;for(const f of files){
  if(invEditing.photos.length>=40){failures.push('40-photo limit reached');break}
  try{const blob=await saleJpeg(f);const name=crypto.randomUUID()+'.jpg';const {error}=await sb.storage.from(saleBucket).upload(invEditing.id+'/'+name,blob,{contentType:'image/jpeg',upsert:false});if(error)throw error;invEditing.photos.push(name);invDirty=true;count++;invMessage='Uploaded '+count+' photo(s)…';render()}catch(e){failures.push(f.name+': '+e.message)}
 }if(invDirty)await persistInventory();await loadSaleImages();invMessage=count+' sale photo(s) saved.'+(failures.length?' '+failures.join('; '):'');invError=failures.length>0;});
}
function invUpdatePreview(){const el=$('#invAdPreview');if(el&&invEditing)el.textContent=listingAdText(invEditing,invEditing.status==='published'?listingUrl(invEditing.id):'')}
async function invSell(r,d,{fromEditor=false}={}){
 if(invBusy||!invDealAccess()||view!=='inventory'||(!r&&!d)||d?.status==='sold')return;
 const title=listingTitle(d?.vehicle||r?.v||{});
 if(!confirm('Sell '+title+'? This removes it from public inventory and opens the Deal Manager for customer paperwork. No payment or loan is recorded yet.'))return;
 const epoch=authEpoch;let sold=false;invBusy=true;invError=false;invMessage='Preparing deal…';render();
 try{
  let item=d;
  if(fromEditor){if(invDirty||!item.id)item=await persistInventory()}
  else if(!item){invEditing={inspection_id:r.id,vehicle:vehicleFromInspection(r),price:null,headline:'',description:'',features:'',guarantee:'',photos:[],status:'draft'};invDirty=true;item=await persistInventory()}
  if(epoch!==authEpoch||!invDealAccess())return;
  if(typeof vhRequire==='function')await vhRequire(DalesVehicleHistory.source(item.inspection_id,item.id,item.vehicle?.vin));
  const result=await sb.rpc('dales_inventory_action',{p_id:item.id,p_action:'sold',p_revision:item.revision});
  if(result.error)throw result.error;sold=true;
  if(epoch!==authEpoch||!invDealAccess())return;
  const q=await sb.from('dales_deal_intake').select('id').eq('inventory_id',item.id).maybeSingle();
  if(epoch!==authEpoch||!invDealAccess())return;
  invEditing=null;invDirty=false;invPhotos={};const i=invDrafts.findIndex(x=>x.id===item.id);if(i>=0)invDrafts[i]={...invDrafts[i],status:'sold'};
  invMessage='Vehicle sold. Deal intake created.';
  location.assign(q.data?.id?'/staff/deals/?deal='+encodeURIComponent(q.data.id):'/staff/deals/');
 }catch(e){if(epoch===authEpoch){invError=true;invMessage=sold?'Sale handoff was saved. Open Deal Manager to continue.':(e.message||'Unable to prepare sale. Refresh inventory and try again.');if(sold){invEditing=null;invDirty=false;await loadInventory()}}}
 finally{if(epoch===authEpoch){invBusy=false;render()}}
}
app.addEventListener('input',e=>{const el=e.target,k=el.dataset.invField;if(!k||!invEditing||invEditing.status==='sold'||invBusy||k==='price'&&identity?.role!=='manager')return;if(k.startsWith('vehicle.'))invEditing.vehicle[k.slice(8)]=el.value;else invEditing[k]=el.value;invDirty=true;invUpdatePreview();if(k==='vehicle.vin'&&typeof vehicleHistorySyncUI==='function')vehicleHistorySyncUI()});
app.addEventListener('change',e=>{if(['inventoryPhotoFiles','inventoryCamera'].includes(e.target.id)){const files=Array.from(e.target.files||[]);e.target.value='';void uploadSaleFiles(files)}});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-inv]');if(!b||!identity||view!=='inventory'||invBusy)return;const a=b.dataset.inv;
 if(a==='refresh'){invMessage='';return loadInventory()}
 if(a==='open'||a==='open-sold'||a==='open-legacy'||a==='open-vehicle'){const d=b.dataset.id?invDrafts.find(x=>x.id===b.dataset.id):invDraftFor(b.dataset.source);const r=invSource(b.dataset.source||d?.inspection_id);return invOpenEditor(r,d)}
 if(a==='sell-vehicle'){const d=b.dataset.id?invDrafts.find(x=>x.id===b.dataset.id):invDraftFor(b.dataset.source);const r=invSource(b.dataset.source||d?.inspection_id);return invSell(r,d)}
 if(a==='back'){if(invDirty&&!confirm('Discard unsaved ad changes?'))return;invEditing=null;invDirty=false;invPhotos={};invMessage='';invError=false;history.replaceState(null,'',location.pathname);render();return}
 if(!invEditing)return;
 const d=invEditing;
 if(a==='copy'){try{await navigator.clipboard.writeText(listingAdText(d,d.status==='published'?listingUrl(d.id):''));invMessage='Facebook ad copied.';invError=false;render()}catch{invMessage='Select and copy the ad text manually.';invError=true;render()}return}
 if(d.status==='sold')return;
 if(a==='decode-ad')return invPopulateAd(d);
 if(a==='sync-source'){const r=invSource(d.inspection_id);if(!r)return;if(!confirm('Replace vehicle identification and specifications with the current check-in values? Ad text, price and photos stay unchanged.'))return;const color=d.vehicle.color;d.vehicle=vehicleFromInspection(r);d.vehicle.color=color||d.vehicle.color;invDirty=true;render();return}
 if(a==='photos'||a==='camera'){if(d.id)$('#'+(a==='photos'?'inventoryPhotoFiles':'inventoryCamera')).click();return}
 if(a==='cover'){const i=Number(b.dataset.index);if(i>0&&i<d.photos.length){d.photos.unshift(d.photos.splice(i,1)[0]);invDirty=true;render()}return}
 if(a==='photo-remove'){const i=Number(b.dataset.index);if(i>=0&&i<d.photos.length){d.photos.splice(i,1);invDirty=true;render()}return}
 if(a==='save')return invRun(async()=>{await persistInventory();await loadSaleImages();invMessage='Draft saved centrally.'});
 if(a==='sold')return invSell(invSource(d.inspection_id),d,{fromEditor:true});
 if(['publish','hide'].includes(a)&&identity.role==='manager'){
  if(a==='publish'&&!confirm('Publish the current ad, asking price and selected sale photos publicly? Verify details and warranty claims first.'))return;
  if(a==='hide'&&!confirm('Remove this vehicle from customer inventory? The draft will be retained.'))return;
  if(a==='sold'&&!confirm('Mark this vehicle sold, remove its public listing and queue its vehicle details for deal management? This does not record an actual sale price, payment, or loan.'))return;
  return invRun(async()=>{if(invDirty||!d.id)await persistInventory();const item=invEditing;if(a==='publish'&&typeof vhRequire==='function')await vhRequire(DalesVehicleHistory.source(item.inspection_id,item.id,item.vehicle?.vin));const {error}=await sb.rpc('dales_inventory_action',{p_id:item.id,p_action:a,p_revision:item.revision});if(error)throw error;const q=await sb.from('dales_inventory_drafts').select('*').eq('id',item.id).single();if(q.error)throw q.error;setInvRow(q.data);await loadSaleImages();invMessage=a==='publish'?'Vehicle published.':a==='hide'?'Listing removed from public inventory.':'Sold. Deal intake queued.';});
 }
});

function dealsPage(){
 if(identity?.role!=='manager')return header()+'<main class="dash"><section class="card"><h1>Deal management</h1><p>Manager access is required.</p><a class="navlink" href="/staff/">Staff home</a></section></main>';
 return header()+'<main class="dash inventory-admin"><div class="heading"><div><h1>Deal management</h1><p class="muted">Sold vehicle intake</p></div><div class="inline"><a class="navlink" href="/staff/inventory/">Inventory</a><button data-deals="refresh" '+(invLoading?'disabled':'')+'>Refresh</button></div></div>'+invNotice()+
 '<div class="stats"><div class="stat"><small>Pending deal intake</small><strong>'+invDeals.length+'</strong></div></div><section class="card"><h2>Pending deals</h2>'+(invLoading?'<p>Loading…</p>':invDeals.length?invDeals.map(d=>'<details class="deal-row"><summary><strong>'+esc(listingTitle(d.vehicle))+'</strong> · Stock '+esc(d.vehicle?.stock||'—')+' <span class="pill warn">Pending intake</span></summary><div class="grid two"><div><small>VIN</small><p>'+esc(d.vehicle?.vin||'—')+'</p></div><div><small>Odometer</small><p>'+esc(listingMileage(d.vehicle?.mileage))+'</p></div><div><small>Advertised price (not final sale price)</small><p>'+esc(listingPrice(d.advertised_price))+'</p></div><div><small>Handoff date</small><p>'+esc(new Date(d.created_at).toLocaleDateString())+'</p></div></div></details>').join(''):'<div class="empty"><h3>No pending deals</h3><p>Mark a vehicle sold in Inventory to transfer it here.</p></div>')+'</section><section class="card"><h2>Account management</h2><p class="muted">This is the deal intake stage. Customer records, final deal terms, BHPH payment schedules, receipts, ledgers and sale documents are not yet implemented. Continue using CarPay for existing accounts and payments.</p></section></main>';
}
app.addEventListener('click',e=>{if(view==='deals'&&identity?.role==='manager'&&e.target.closest('[data-deals="refresh"]'))void loadInventory()});

function legacySourceCard(d){
 if(!d.legacy_source_id)return '';
 return '<section class="card"><h2>Original Facebook advertisement</h2><p class="muted">Imported '+esc(d.legacy_source_date||'')+' post; missing details are left blank. This is an existing stock import, not an inspection report. Check that pricing, availability, mileage and any previous warranty claims are still correct.</p><div class="inline">'+(d.legacy_photo_ids||[]).map((id,i)=>/^[0-9]+$/.test(id)?'<a class="navlink" target="_blank" rel="noopener" href="https://www.facebook.com/photo/?fbid='+esc(id)+'&amp;set=pcb.'+esc(d.legacy_source_id)+'">Original photo '+(i+1)+'</a>':'').join('')+'</div></section>';
}


