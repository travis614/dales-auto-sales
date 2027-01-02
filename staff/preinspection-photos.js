/* Private inspection photographs, optimized locally unless original quality is selected. */
const photoBucket='dales-preinspection-photos';
const photoTypes={
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',
 heic:'image/heic',heif:'image/heif'
};
const photoCategories=['General','Exterior','Interior','Damage','VIN-Odometer','Engine-bay','Underbody','Other'];
const photoStates=new Map();
let photoOwner=null,photoDisplayed=null,photoActiveOps=0;
function photoReset(){
 for(const s of photoStates.values())for(const p of s.previews.values())if(p.url)URL.revokeObjectURL(p.url);
 photoStates.clear();photoOwner=null;photoDisplayed=null;
}
function photoState(id){
 if(photoOwner!==identity?.id){photoReset();photoOwner=identity?.id||null}
 if(!photoStates.has(id))photoStates.set(id,{id,owner:photoOwner,files:[],previews:new Map(),category:'General',keepOriginal:false,attempted:false,loading:false,uploading:false,removing:false,message:'',error:false});
 return photoStates.get(id);
}
function photoStillAuthorized(s){return identity?.id===s.owner&&photoStates.get(s.id)===s&&!!sb}
function photoOriginal(name){return name.replace(/^[0-9a-f-]{36}_/,'')}
function photoSize(n){return Number.isFinite(n)?(n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'):''}
function photoType(file){
 const ext=String(file.name||'').split('.').pop().toLowerCase();
 const guess=photoTypes[ext],type=String(file.type||'').toLowerCase();
 if(!guess)return null;
 if(!type||type==='application/octet-stream')return {ext,type:guess};
 if(type===guess||(['heic','heif'].includes(ext)&&['image/heic','image/heif','image/heic-sequence','image/heif-sequence'].includes(type)))return {ext,type};
 return null;
}
// Keep small files, PNG diagrams and HEIC/HEIF originals unchanged. The operator
// may explicitly retain a full-resolution original for condition evidence.
async function photoPrepare(file,kind,keepOriginal=false){
 if(keepOriginal||file.size<=750*1024||!['image/jpeg','image/webp'].includes(kind.type))return {file,kind};
 let img;
 try{
  try{img=await createImageBitmap(file)}catch{
   const url=URL.createObjectURL(file);
   try{img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=url})}finally{URL.revokeObjectURL(url)}
  }
  const scale=Math.min(1,2400/Math.max(img.width,img.height)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
  if(blob&&blob.type==='image/jpeg'&&blob.size>0&&blob.size<file.size*.85){
   return {file:new File([blob],file.name.replace(/\.[^.]+$/,'.jpg'),{type:'image/jpeg',lastModified:file.lastModified}),kind:{ext:'jpg',type:'image/jpeg'}};
  }
 }catch{/* Unsupported decoding or compression failure: upload the original. */}
 finally{img?.close?.()}
 return {file,kind};
}
function photoPath(s,f,kind){
 const stem=String(f.name).replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g,'-').slice(0,90)||'photo';
 const cat=photoCategories.includes(s.category)?s.category:'General';
 return s.id+'/'+crypto.randomUUID()+'_'+cat+'_'+stem+'.'+kind.ext;
}
function photoCard(){return '<section class="card" id="photoPanel" aria-label="Pre-inspection photos"><h2>Pre-inspection photos</h2><p class="muted">Loading photo section…</p></section>'}
function photoCardMarkup(s,r){
 const ready=!!revisions[r.id]&&!pending[r.id]?.conflict;
 const disabled=!ready||lockedRecord()||s.uploading||s.removing||s.loading;
 const fileInput='accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"';
 const notice=s.message?'<div class="info '+(s.error?'alert':'')+'" role="status">'+esc(s.message)+'</div>':'';
 const files=s.files.map(f=>{
 const display=photoOriginal(f.name),p=s.previews.get(f.name),type=f.name.split('.').pop().toLowerCase();
 const showImage=p?.url&&!['heic','heif'].includes(type);
 return '<article class="photo-tile">'+(showImage?'<a href="'+esc(p.url)+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" src="'+esc(p.url)+'" alt="'+esc(display)+'"></a>':'<div class="photo-placeholder">'+(p?.busy?'Loading preview…':p?.url?'Original ready to download':(['heic','heif'].includes(type)?'HEIC / HEIF photo':'Photo stored privately'))+'</div>')+'<div class="photo-tile-body"><strong class="photo-filename" title="'+esc(display)+'">'+esc(display)+'</strong><small class="muted">'+esc([f.created_at?new Date(f.created_at).toLocaleString():'',photoSize(f.metadata?.size)].filter(Boolean).join(' · '))+'</small>'+(p?.error?'<small class="error">'+esc(p.error)+'</small>':'')+'<div class="inline photo-actions">'+(!showImage&&!['heic','heif'].includes(type)?'<button data-photo="preview" data-name="'+esc(f.name)+'" '+(p?.busy?'disabled':'')+'>Preview</button>':'')+'<button data-photo="download" data-name="'+esc(f.name)+'" '+(p?.busy?'disabled':'')+'>Download</button>'+(identity?.role==='manager'?'<button class="danger" data-photo="remove" data-name="'+esc(f.name)+'" '+(s.uploading||s.removing?'disabled':'')+'>Remove</button>':'')+'</div></div></article>';
 }).join('');
 return '<div class="inline between"><h2>Pre-inspection photos</h2><span class="pill '+(s.files.length?'ok':'')+'">'+s.files.length+' photo'+(s.files.length!==1?'s':'')+'</span></div><p class="muted">Capture the condition of the vehicle before repairs or cleaning. Photos are stored privately with this inspection and are available to authorized staff on any device.</p>'+notice+
 (!ready?'<div class="info">Wait for the initial inspection to save centrally before uploading photos.</div>':lockedRecord()?'<div class="info">Retail-approved inspection — a manager must add or remove photos.</div>':'<div class="photo-toolbar"><div class="field"><label for="photoCategory">Photo category</label><select id="photoCategory" '+(s.uploading?'disabled':'')+'>'+photoCategories.map(c=>'<option '+(c===s.category?'selected':'')+'>'+esc(c)+'</option>').join('')+'</select></div><div class="inline"><button class="primary" data-photo="choose" '+(disabled?'disabled':'')+'>Upload photos</button><button data-photo="camera" '+(disabled?'disabled':'')+'>Take photo</button></div></div><input hidden type="file" id="photoFiles" '+fileInput+' multiple><input hidden type="file" id="photoCamera" '+fileInput+' capture="environment"><label class="inline"><input type="checkbox" id="photoKeepOriginal" '+(s.keepOriginal?'checked ':'')+(s.uploading?'disabled':'')+'> Keep full-resolution original</label><p class="muted">Large JPG and WebP photos are optimized automatically unless original quality is selected. Use original quality when fine details need to be preserved. JPG, PNG, WebP or HEIC/HEIF · up to 20 MB per photo.</p>')+
 '<div class="inline between"><h3>Saved photos</h3><button class="ghost" data-photo="refresh" '+(!ready||s.loading||s.uploading?'disabled':'')+'>Refresh photos</button></div>'+(s.loading?'<p class="muted">Loading stored photos…</p>':'')+(files?'<div class="photo-grid">'+files+'</div>':!s.loading?'<p class="muted">No pre-inspection photos uploaded yet.</p>':'');
}
function photoSyncUI(){
 if(!identity){if(photoOwner)photoReset();return}
 if(photoOwner&&photoOwner!==identity.id)photoReset();
 const panel=$('#photoPanel');
 const r=view==='edit'&&current&&current.step===0?current:null;
 if(photoDisplayed&&(!r||photoDisplayed!==r.id)){
   const previous=photoStates.get(photoDisplayed);
   if(previous&&!previous.uploading){for(const p of previous.previews.values())if(p.url)URL.revokeObjectURL(p.url);previous.previews.clear();previous.attempted=false}
   photoDisplayed=null;
 }
 if(!panel||!r)return;
 const s=photoState(r.id);photoDisplayed=r.id;
 const html=photoCardMarkup(s,r);
 if(panel._photoMarkup!==html){panel.innerHTML=html;panel._photoMarkup=html}
 if(revisions[r.id]&&!pending[r.id]?.conflict&&!s.attempted&&!s.loading)void photoRefresh(s);
}
async function photoRefresh(s){
 if(s.loading||!photoStillAuthorized(s))return;
 s.attempted=true;s.loading=true;photoSyncUI();
 try{
  const files=[];for(let offset=0;;offset+=100){
   const {data,error}=await sb.storage.from(photoBucket).list(s.id,{limit:100,offset,sortBy:{column:'created_at',order:'desc'}});
   if(error)throw error;if(!photoStillAuthorized(s))return;
   const batch=data||[];files.push(...batch.filter(f=>f.id&&typeof f.name==='string'&&/^[0-9a-f-]{36}_[A-Za-z0-9_.-]{1,180}$/.test(f.name)));
   if(batch.length<100)break;
  }
  const names=new Set(files.map(f=>f.name));for(const [n,p] of s.previews)if(!names.has(n)){if(p.url)URL.revokeObjectURL(p.url);s.previews.delete(n)}
  s.files=files;
 }catch(e){s.message='Could not list photos: '+(e.message||'Storage connection failed');s.error=true}
 finally{s.loading=false;photoSyncUI()}
 // Preview one small photo automatically; all other photos are fetched only on request.
 if(photoDisplayed===s.id&&photoStillAuthorized(s)){
  for(const f of s.files.filter(f=>f.metadata?.size>0&&f.metadata.size<=750*1024&&!/\.(heic|heif)$/i.test(f.name)).slice(0,1)){
    if(photoDisplayed!==s.id||!photoStillAuthorized(s))break;
    if(!s.previews.has(f.name))await photoPreview(s,f.name);
  }
 }
}
async function photoPreview(s,name){
 if(!photoStillAuthorized(s)||!s.files.some(f=>f.name===name))return null;
 const existing=s.previews.get(name);if(existing?.url)return existing.url;if(existing?.busy)return null;
 const p={busy:true,url:null,error:''};s.previews.set(name,p);photoSyncUI();
 try{
  const {data,error}=await sb.storage.from(photoBucket).download(s.id+'/'+name);
  if(error)throw error;if(!photoStillAuthorized(s)||s.previews.get(name)!==p)return null;
  p.url=URL.createObjectURL(data);return p.url;
 }catch(e){p.error=e.message||'Photo download failed';return null}
 finally{p.busy=false;photoSyncUI()}
}
async function photoUpload(s,files){
 if(s.uploading||s.loading||!photoStillAuthorized(s)||!revisions[s.id]||pending[s.id]?.conflict||view!=='edit'||current?.id!==s.id||lockedRecord())return;
 s.uploading=true;s.error=false;photoActiveOps++;let saved=0,failures=[];const keepOriginal=s.keepOriginal;
 try{
  for(const f of files){
   if(!photoStillAuthorized(s))break;
   if(!f.size||f.size>20*1048576){failures.push(f.name+': file must be 1 byte to 20 MB');continue}
   const kind=photoType(f);if(!kind){failures.push(f.name+': unsupported image type');continue}
   s.message='Uploading '+(saved+failures.length+1)+' of '+files.length+' photos…';photoSyncUI();
   try{
    const prepared=await photoPrepare(f,kind,keepOriginal);
    if(!photoStillAuthorized(s))break;
    const path=photoPath(s,prepared.file,prepared.kind);
    const {error}=await sb.storage.from(photoBucket).upload(path,prepared.file,{contentType:prepared.kind.type,upsert:false,cacheControl:'0'});
    if(error)throw error;saved++;
    if(photoStillAuthorized(s)){
      const name=path.split('/')[1];
      if(photoDisplayed===s.id)s.previews.set(name,{busy:false,error:'',url:URL.createObjectURL(prepared.file)});
    }
   }catch(e){failures.push(f.name+': '+(e.message||'Upload failed'))}
  }
  if(photoStillAuthorized(s)){
   s.message=saved+' of '+files.length+' photo'+(files.length===1?'':'s')+' saved centrally.'+(failures.length?' Not uploaded: '+failures.join('; '):'');
   s.error=failures.length>0;
   await photoRefresh(s);
  }
 }finally{s.uploading=false;photoActiveOps--;photoSyncUI()}
}
app.addEventListener('change',e=>{
 const t=e.target;if(!identity||view!=='edit'||!current||current.step!==0)return;
 if(t.id==='photoCategory'){photoState(current.id).category=t.value;return}
 if(t.id==='photoKeepOriginal'){photoState(current.id).keepOriginal=t.checked;return}
 if(['photoFiles','photoCamera'].includes(t.id)){const files=Array.from(t.files||[]);t.value='';if(files.length)void photoUpload(photoState(current.id),files)}
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-photo]');if(!b||!identity||view!=='edit'||!current||current.step!==0)return;
 const s=photoState(current.id),action=b.dataset.photo,name=b.dataset.name;
 if(action==='choose'||action==='camera'){if(!lockedRecord()&&!s.uploading&&!s.loading&&!pending[s.id]?.conflict&&revisions[s.id])$('#'+(action==='choose'?'photoFiles':'photoCamera'))?.click();return}
 if(action==='refresh'){s.message='';s.error=false;await photoRefresh(s);return}
 if(!s.files.some(f=>f.name===name))return;
 if(action==='preview'||action==='download'){
  const url=await photoPreview(s,name);if(url&&action==='download'&&photoStillAuthorized(s)){const a=document.createElement('a');a.href=url;a.download=photoOriginal(name);document.body.appendChild(a);a.click();a.remove()}return;
 }
 if(action==='remove'&&identity.role==='manager'&&!s.uploading&&!s.removing){
  if(!confirm('Permanently remove this pre-inspection photo? This cannot be undone.'))return;
  s.removing=true;s.message='Removing photo…';s.error=false;photoActiveOps++;photoSyncUI();
  try{const {error}=await sb.storage.from(photoBucket).remove([s.id+'/'+name]);if(error)throw error;
   await photoRefresh(s);if(s.files.some(f=>f.name===name))throw Error('Photo was not removed. Check your permissions.');
   s.message='Photo removed.';
  }catch(e){s.error=true;s.message=e.message||'Photo removal failed'}
  finally{s.removing=false;photoActiveOps--;photoSyncUI()}
 }
});
