/* NMVTIS is obtained at acquisition, retained privately, and reused at sale.
   No API credentials, report files, or private metadata enter public listings. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DalesVehicleHistory=api})(globalThis,function(){
 'use strict';
 const vin=v=>String(v||'').trim().toUpperCase(), valid=v=>/^[A-HJ-NPR-Z0-9]{17}$/.test(vin(v));
 const date=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const exceptions=['Salvage title / certificate of destruction','Non-motorized vehicle','Vehicle type not reported to NMVTIS','Other rule-based title-brand exception'];
 function source(inspectionId,inventoryId,value){
  const kind=inspectionId?'inspection':'inventory',id=String(inspectionId||inventoryId||'');
  if(!id||!(kind==='inspection'?/^[A-Za-z0-9_-]{1,100}$/:/^[0-9a-f-]{36}$/).test(id))return null;
  return {kind,id,key:kind+':'+id,vin:vin(value)};
 }
 function reportPath(s,path){return !!s&&typeof path==='string'&&path.startsWith('intake/'+s.kind+'/'+s.id+'/')&&/^[0-9a-f-]{36}\.pdf$/.test(path.split('/').at(-1))}
 function error(s,n,asOf=date()){
  if(!s||!valid(s.vin))return 'Enter and verify the full VIN.';
  if(!n||n.intakeVin!==s.vin||n.intakeSource!==s.key)return 'Vehicle history is not recorded for this intake and VIN.';
  if(n.status==='exempt')return exceptions.includes(n.exemption)&&String(n.details||'').trim()?'':'Document the applicable exception and evidence.';
  if(n.status!=='required'||n.report?.vin!==s.vin||!reportPath(s,n.report?.path))return 'Attach the actual VinAudit report for this VIN.';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(n.reportDate||'')||!Number.isFinite(Date.parse(n.reportDate))||n.reportDate>asOf)return 'Enter a valid report date on or before the review date.';
  if(n.titleVerified!==true)return 'Verify the title information against the report.';
  if(!['none','disclosed'].includes(n.findings))return 'Record the report findings.';
  if(n.findings==='disclosed'&&!String(n.details||'').trim())return 'Record the value-affecting findings for buyer disclosure.';
  return '';
 }
 return Object.freeze({vin,valid,date,source,reportPath,error,exceptions});
});
if(typeof app!=='undefined'){
 const vhBucket='dales-nmvtis-reports',vhTable='dales_vehicle_history';
 let vhState=null;
 function vhReset(){vhState=null}
 const vhAccess=()=>typeof canProcessDeals==='function'?canProcessDeals():identity?.role==='manager';
 function vhSourceNow(){
  if(view==='edit'&&current)return DalesVehicleHistory.source(current.id,null,current.v?.vin);
  if(view==='inventory'&&invEditing)return DalesVehicleHistory.source(invEditing.inspection_id,invEditing.id,invEditing.vehicle?.vin);
  return null;
 }
 function vhDealSource(row,d){return DalesVehicleHistory.source(row?.inspection_id,row?.inventory_id,d?.vehicle?.vin||row?.vehicle?.vin)}
 function vhCurrent(s){return vhAccess()&&authEpoch===s.epoch&&identity.id===s.actor&&vhState===s&&vhSourceNow()?.key===s.source.key&&vhSourceNow()?.vin===s.source.vin}
 async function vhRead(s){
  if(!s)return null;
  const q=await sb.from(vhTable).select('source_key,vin,payload,revision').eq('source_key',s.key).maybeSingle();
  if(q.error)throw q.error;return q.data;
 }
 function vhPayload(s,row){
  const old=row?.payload||{};
  if(row?.vin===s.vin&&old.intakeSource===s.key&&old.intakeVin===s.vin)return structuredClone(old);
  return {intakeSource:s.key,intakeVin:s.vin,status:'required',provider:'VinAudit',reportDate:'',titleVerified:false,findings:'',details:'',previous:[...(old.previous||[]),...(old.report?[old.report]:[])]};
 }
 function vhSelect(k,label,options,n){return '<label class="field"><span>'+esc(label)+'</span><select data-vh-field="'+k+'"><option value="">Select…</option>'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(n[k]===v?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>'}
 function vhMarkup(s){
  if(!s)return '<p class="muted">Save the intake record before attaching the report.</p>';
  if(s.loading)return '<p class="muted">Loading vehicle history…</p>';
  const n=s.draft,valid=DalesVehicleHistory.valid(s.source.vin),err=DalesVehicleHistory.error(s.source,n);
  if(!n)return '<p class="info alert">'+esc(s.notice||'Unable to load vehicle history.')+'</p><button data-vh-action="reload">Retry</button>';
  let html='<p><span class="pill '+(err?'warn':'ok')+'">'+(err?'Review required':'Intake history complete')+'</span> '+esc(s.source.vin||'VIN missing')+'</p>';
  if(s.notice)html+='<p class="info" role="status">'+esc(s.notice)+'</p>';
  if(!valid)return html+'<p class="muted">Enter the full VIN first. You may continue the inspection and return later.</p>';
  html+='<div class="grid two">'+vhSelect('status','Vehicle history requirement',[['required','Required — VinAudit'],['exempt','Documented exception']],n);
  if(n.status==='exempt')html+=vhSelect('exemption','Exception',DalesVehicleHistory.exceptions.map(x=>[x,x]),n)+'<label class="field wide"><span>Exception reason / evidence</span><textarea data-vh-field="details" rows="3">'+esc(n.details||'')+'</textarea></label>';
  else html+='<label class="field"><span>Report date</span><input type="date" data-vh-field="reportDate" value="'+esc(n.reportDate||'')+'"></label><label class="field"><span>Title information verified against report</span><input type="checkbox" data-vh-field="titleVerified" '+(n.titleVerified?'checked':'')+'></label>'+vhSelect('findings','Report findings',[['none','No value-affecting irregularities found'],['disclosed','Irregularities to disclose at sale']],n)+(n.findings==='disclosed'?'<label class="field wide"><span>Findings for buyer disclosure</span><textarea data-vh-field="details" rows="3">'+esc(n.details||'')+'</textarea></label>':'');
  html+='</div>';
  if(n.status!=='exempt')html+='<div class="inline"><a class="navlink" href="https://www.vinaudit.com/" target="_blank" rel="noopener">Open VinAudit</a><label class="field"><span>Attach actual report PDF</span><input type="file" id="vh-upload" accept="application/pdf,.pdf"></label>'+(n.report?'<button data-vh-action="download">Download retained PDF</button>':'')+'</div><p class="muted">'+(n.report?'Retained: '+esc(n.report.filename)+' · '+esc(n.report.uploadedBy||'Staff'):'No report attached.')+'</p>';
  html+='<div class="inline"><button class="primary" data-vh-action="save">Save intake history</button><button data-vh-action="reload">Reload</button></div>'+(err?'<p class="muted">'+esc(err)+'</p>':'')+(s.dirty?'<p class="muted">Unsaved review changes.</p>':'');
  return html;
 }
 function vhDraw(){
  const el=document.getElementById('vh-panel');if(!el)return;
  const state=vhState,html=!vhAccess()?'<p class="muted">Sales staff or a manager must retain and review the VinAudit report during intake. You can continue the inspection.</p>':vhMarkup(state);
  el.innerHTML=html;if(state?.busy)el.querySelectorAll('input,select,textarea,button').forEach(e=>e.disabled=true);
 }
 async function vhLoad(s){
  s.loading=true;vhDraw();
  try{const row=await vhRead(s.source);if(!vhCurrent(s))return;s.row=row;s.draft=vhPayload(s.source,row);s.dirty=false;s.notice=''}
  catch(e){if(vhCurrent(s)){s.notice=e.message||'Unable to load intake history.';s.draft=null}}
  finally{if(vhCurrent(s)){s.loading=false;vhDraw()}}
 }
 function vhPanel(){return '<section class="card"><h2>Vehicle history / NMVTIS</h2><p class="muted">Obtain and review the report at intake. Deal Manager will reuse it for customer paperwork.</p><div id="vh-panel"><p class="muted">Loading…</p></div></section>'}
 function vehicleHistorySyncUI(){
  const el=document.getElementById('vh-panel');if(!el)return;
  if(!vhAccess()){vhState=null;vhDraw();return}
  const source=vhSourceNow();
  if(!source){vhState=null;vhDraw();return}
  if(!vhState||vhState.epoch!==authEpoch||vhState.source.key!==source.key||vhState.source.vin!==source.vin){vhState={source,actor:identity.id,epoch:authEpoch,loading:true,dirty:false};if(!DalesVehicleHistory.valid(source.vin)){vhState.loading=false;vhState.draft=vhPayload(source,null);vhDraw()}else void vhLoad(vhState)}
  else if(!el.querySelector('[data-vh-field], [data-vh-action]'))vhDraw();
 }
 async function vhEnsureSaved(s){
  if(view==='edit'){
   const deadline=Date.now()+20000;
   while(syncBusy&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
   if(!syncBusy)await flushPending();
   if(syncBusy||pending[s.source.id])throw Error('Save the inspection centrally before retaining vehicle history.');
  }else if(view==='inventory'&&s.source.kind==='inventory'&&invDirty){await persistInventory()}
  if(!vhCurrent(s))throw Error('Vehicle or session changed.');
 }
 async function vhSave(s){
  await vhEnsureSaved(s);
  const val={source_key:s.source.key,vin:s.source.vin,payload:structuredClone(s.draft),updated_by:s.actor,updated_at:new Date().toISOString()};
  const q=s.row?await sb.from(vhTable).update({vin:val.vin,payload:val.payload,updated_by:val.updated_by,updated_at:val.updated_at,revision:s.row.revision+1}).eq('source_key',s.source.key).eq('revision',s.row.revision).select('source_key,vin,payload,revision').maybeSingle():await sb.from(vhTable).insert(val).select('source_key,vin,payload,revision').single();
  if(q.error)throw q.error;if(!q.data)throw Error('Another staff member changed this record. Reload before saving.');
  if(vhCurrent(s)){s.row=q.data;s.draft=structuredClone(q.data.payload);s.dirty=false}
 }
 async function vhOperation(action,file){
  const s=vhState;if(!s||!vhCurrent(s)||s.busy)return;
  if(action==='reload'){if(s.dirty&&!confirm('Discard unsaved vehicle history review changes?'))return;return vhLoad(s)}
  if(!s.draft||!DalesVehicleHistory.valid(s.source.vin))return;
  if(action==='upload'&&!confirm('Confirm this is the actual VinAudit report for VIN '+s.source.vin+'. The original PDF will be retained privately.'))return;
  s.busy=true;s.notice='';vhDraw();
  try{
   if(action==='upload'){
    if(!file||!file.size||file.size>15728640||!(/\.pdf$/i.test(file.name)||file.type==='application/pdf'))throw Error('Choose a PDF report under 15 MB.');
    await vhEnsureSaved(s);const bytes=await file.arrayBuffer(),pdf=await PDFLib.PDFDocument.load(bytes);
    if(pdf.getPageCount()<1||pdf.getPageCount()>80)throw Error('Report must contain 1–80 pages.');if(!vhCurrent(s))return;
    const path='intake/'+s.source.kind+'/'+s.source.id+'/'+crypto.randomUUID()+'.pdf';
    const q=await sb.storage.from(vhBucket).upload(path,new Blob([bytes],{type:'application/pdf'}),{contentType:'application/pdf',upsert:false});if(q.error)throw q.error;if(!vhCurrent(s))return;
    const n=s.draft;s.draft={...n,status:'required',provider:'VinAudit',reportDate:'',titleVerified:false,findings:'',details:'',previous:[...(n.previous||[]),...(n.report?[n.report]:[])],report:{path,vin:s.source.vin,filename:String(file.name).slice(0,160),uploadedBy:identity.name||identity.email||'Manager',uploadedById:s.actor,uploadedAt:new Date().toISOString()}};s.dirty=true;
    await vhSave(s);s.notice='Report retained. Complete the date, title verification and findings, then save.';
   }else if(action==='save'){
    if(s.draft.status==='exempt'&&!DalesVehicleHistory.exceptions.includes(s.draft.exemption))throw Error('Select the documented exception.');
    await vhSave(s);s.notice=DalesVehicleHistory.error(s.source,s.draft)?'Draft saved; review is not yet complete.':'Intake history saved and ready for retail.';
   }else if(action==='download'){
    const r=s.draft.report;if(!DalesVehicleHistory.reportPath(s.source,r?.path)||r.vin!==s.source.vin)throw Error('No matching retained report.');
    const q=await sb.storage.from(vhBucket).download(r.path);if(q.error)throw q.error;if(!vhCurrent(s))return;
    const url=URL.createObjectURL(q.data),a=document.createElement('a');a.href=url;a.download='VinAudit-'+s.source.vin+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
   }
  }catch(e){if(vhCurrent(s))s.notice=e.message||'Vehicle history operation failed.'}
  finally{if(vhCurrent(s)){s.busy=false;vhDraw()}}
 }
 async function vhRequire(s){
  // Invalid-VIN sample deals can still be exercised, but official printing retains
  // the existing VIN and history checks. Real VINs must be cleared at intake.
  if(!s||!DalesVehicleHistory.valid(s.vin))return;
  const row=await vhRead(s),err=DalesVehicleHistory.error(s,row?.vin===s.vin?row.payload:null);
  if(err)throw Error('Vehicle history required at intake: '+err+' Open check-in or the inventory vehicle record.');
 }
 async function vhLoadDeal(row,d,{refresh=false}={}){
  const s=vhDealSource(row,d);if(!s||!DalesVehicleHistory.valid(s.vin)||d.bhphTestAccount&&identity?.role!=='manager')return false;
  // Existing deal snapshots (including uploaded legacy reports) remain intact.
  if(!refresh&&(d.nmvtis?.report||d.nmvtis?.status==='exempt'))return false;
  const result=await vhRead(s);if(!result||result.vin!==s.vin)return false;
  if(DalesVehicleHistory.error(s,result.payload,d.date||DalesVehicleHistory.date()))return false;
  d.nmvtis=structuredClone(result.payload);return true;
 }
 app.addEventListener('input',e=>{const k=e.target.dataset.vhField,s=vhState;if(!k||!s||!vhCurrent(s)||s.busy||!s.draft)return;s.draft[k]=e.target.type==='checkbox'?e.target.checked:e.target.value;s.dirty=true});
 app.addEventListener('change',e=>{if(e.target.id==='vh-upload'){void vhOperation('upload',e.target.files?.[0]);return}const k=e.target.dataset.vhField;if(k==='status'||k==='findings')vhDraw()});
 app.addEventListener('click',e=>{const b=e.target.closest('[data-vh-action]');if(b)void vhOperation(b.dataset.vhAction)});
 Object.assign(globalThis,{vhReset,vhPanel,vehicleHistorySyncUI,vhDealSource,vhRequire,vhLoadDeal});
}
