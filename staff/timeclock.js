/* Private staff time clock, using database timestamps and audited manager corrections. */
const timeZone='America/Los_Angeles';
let timeRows=[],timeOpen=[],timeStaff=[],timeLoaded=false,timeStatusReady=false,timeLoading=false,timeBusy=false,timeError='',timeNotice='',timeRequest=0,timeFrom='',timeThrough='',timeEmployee='all',timeEdit=null,timeAuditId='',timeAudit=null;
const timeManager=()=>identity?.role==='manager'&&view==='timeadmin';
const timeWorkspace=()=>view==='timeclock'||timeManager();
function timeParts(value,clock=false){let options={timeZone,year:'numeric',month:'2-digit',day:'2-digit',...(clock?{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}:{})};return Object.fromEntries(new Intl.DateTimeFormat('en-US',options).formatToParts(new Date(value)).map(p=>[p.type,p.value]))}
function timeLocal(value,clock=false){if(!value)return '';let p=timeParts(value,clock);return p.year+'-'+p.month+'-'+p.day+(clock?'T'+p.hour+':'+p.minute+':'+p.second:'')}
function timeDate(value){return value?new Date(value).toLocaleString('en-US',{timeZone,dateStyle:'short',timeStyle:'medium'}):'—'}
function timeDefaultRange(){let today=timeLocal(Date.now()),d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));timeFrom=d.toISOString().slice(0,10);timeThrough=today}
function timeReset(){timeRequest++;timeRows=[];timeOpen=[];timeStaff=[];timeLoaded=false;timeStatusReady=false;timeLoading=false;timeBusy=false;timeError='';timeNotice='';timeFrom='';timeThrough='';timeEmployee='all';timeEdit=null;timeAuditId='';timeAudit=null}
function timeDuration(seconds){let n=Math.max(0,Math.floor(Number(seconds)||0)),h=Math.floor(n/3600),m=Math.floor(n%3600/60);return h+'h '+String(m).padStart(2,'0')+'m'}
const timeHours=seconds=>(Math.max(0,Number(seconds)||0)/3600).toFixed(2);
function timeElapsed(e){return Math.max(0,(Date.now()-Date.parse(e.clock_in))/1000)}
function timeRowsFiltered(){return timeRows.filter(e=>!timeManager()?e.employee_id===identity?.id:timeEmployee==='all'||e.employee_id===timeEmployee)}
function timeClosedSeconds(rows){return rows.filter(e=>!e.voided&&e.clock_out).reduce((s,e)=>s+Number(e.period_seconds||0),0)}
function timeLabel(e){return timeStaff.find(u=>u.id===e.employee_id)?.name||e.employee_label}
function timeNoticeHtml(){return (timeError?'<p class="info alert" role="alert">'+esc(timeError)+'</p>':'')+(timeNotice?'<p class="info" role="status">'+esc(timeNotice)+'</p>':'')}
function timeRangeForm(){return '<form id="timeRangeForm" class="time-filters"><label>From<input type="date" id="timeFrom" value="'+esc(timeFrom)+'" required></label><label>Through<input type="date" id="timeThrough" value="'+esc(timeThrough)+'" required></label>'+(timeManager()?'<label>Employee<select id="timeEmployee"><option value="all">All employees</option>'+[...new Map([...timeStaff.map(u=>[u.id,u.name]),...timeRows.map(e=>[e.employee_id,timeLabel(e)])]).entries()].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=>'<option value="'+esc(id)+'" '+(timeEmployee===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>':'')+'<button type="submit" class="primary" '+(timeBusy?'disabled':'')+'>Apply dates</button></form>'}
function timePersonalCard(){
 const e=timeOpen.find(e=>e.employee_id===identity?.id),disabled=timeBusy||!timeStatusReady||timeLoading;
 return '<section class="card time-punch-card"><div><span class="pill '+(e?'ok':'')+'">'+(!timeStatusReady?(timeLoading?'Checking status…':'Status unavailable'):e?'Clocked in':'Clocked out')+'</span><h2 id="timeLiveClock">'+esc(new Date().toLocaleTimeString('en-US',{timeZone,hour:'numeric',minute:'2-digit',second:'2-digit'}))+'</h2><p class="muted">Pacific time</p>'+(e?'<p>Clocked in at '+esc(timeDate(e.clock_in))+' · <strong id="timeElapsed">'+timeDuration(timeElapsed(e))+'</strong> elapsed</p>':'<p>Clock in before starting work.</p>')+'</div><button class="primary time-punch '+(e?'time-clock-out':'')+'" data-time-action="'+(e?'clock_out':'clock_in')+'" '+(disabled?'disabled':'')+'>'+(timeBusy?'Saving punch…':e?'Clock out':'Clock in')+'</button></section>';
}
function timeManagerStatus(){
 let staff=new Map(timeStaff.map(u=>[u.id,u.name]));timeOpen.forEach(e=>{if(!staff.has(e.employee_id))staff.set(e.employee_id,e.employee_label)});
 return '<section class="card"><div class="inline between"><h2>Current clock status</h2><span class="pill ok">'+(timeStatusReady?timeOpen.length+' clocked in':'Checking status')+'</span></div>'+(!timeStatusReady?'<p class="muted">'+(timeError?'Clock status unavailable.':'Loading employee clock status…')+'</p>':staff.size?'<div class="time-staff-list">'+[...staff.entries()].map(([id,name])=>{let e=timeOpen.find(x=>x.employee_id===id);return '<div class="time-staff-row"><strong>'+esc(name)+'</strong><span class="pill '+(e?'ok':'')+'">'+(e?'Clocked in':'Clocked out')+'</span><small>'+(e?'Since '+esc(timeDate(e.clock_in)):'—')+'</small></div>'}).join('')+'</div>':'<p class="muted">No active staff found.</p>')+'</section>'
}
function timeEditForm(){
 if(!timeManager()||!timeEdit)return '';
 const d=timeEdit,entry=d.id?timeRows.find(e=>e.id===d.id)||timeOpen.find(e=>e.id===d.id):null;
 return '<section class="card time-correction"><h2>'+(d.id?'Correct time entry':'Add missed time entry')+'</h2><form id="timeEditForm" class="settings-form">'+(d.id?'<p><strong>'+esc(entry?timeLabel(entry):d.name)+'</strong></p>':'<label>Employee<select id="timeEditEmployee" required><option value="">Choose employee…</option>'+timeStaff.map(s=>'<option value="'+esc(s.id)+'" '+(d.employee===s.id?'selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select></label>')+'<div class="grid two"><label>Clock-in (Pacific time)<input type="datetime-local" step="1" id="timeEditIn" value="'+esc(d.start)+'" required></label><label>Clock-out (Pacific time, optional for open shifts)<input type="datetime-local" step="1" id="timeEditOut" value="'+esc(d.end)+'"></label></div><label>Reason for correction<textarea id="timeEditReason" maxlength="500" rows="2" required>'+esc(d.reason||'')+'</textarea></label><div class="inline"><button class="primary" type="submit" '+(timeBusy?'disabled':'')+'>Save correction</button><button type="button" data-time-action="discard" '+(timeBusy?'disabled':'')+'>Cancel</button></div><p class="muted">Original punches and every correction are retained in the audit history. No automatic meal or time deductions are made.</p></form></section>'
}
function timeAuditMarkup(id){
 if(timeAuditId!==id)return '';
 return '<div class="time-audit"><h3>Time entry history</h3>'+(timeAudit===null?'<p class="muted">Loading…</p>':typeof timeAudit==='string'?'<p class="error">'+esc(timeAudit)+'</p>':timeAudit.length?timeAudit.map(e=>'<div class="tracking-event"><strong>'+esc(e.action.replaceAll('_',' '))+' · '+esc(e.actor_label)+'</strong><small>'+esc(timeDate(e.occurred_at))+(e.reason?' · '+esc(e.reason):'')+'</small>'+(e.previous_entry?'<small>Before: '+esc(timeDate(e.previous_entry.clock_in))+' to '+esc(timeDate(e.previous_entry.clock_out))+'</small>':'')+'<small>After: '+esc(timeDate(e.new_entry.clock_in))+' to '+esc(timeDate(e.new_entry.clock_out))+(e.new_entry.voided?' · Voided':'')+'</small></div>').join(''):'<p class="muted">No audit events found.</p>')+'</div>'
}
function timeReportCard(){
 const rows=timeRowsFiltered(),seconds=timeClosedSeconds(rows);
 const grouped=new Map();for(let e of rows){if(!e.voided&&e.clock_out){let g=grouped.get(e.employee_id)||{name:timeLabel(e),seconds:0};g.seconds+=Number(e.period_seconds||0);grouped.set(e.employee_id,g)}}
 return '<section class="card"><div class="inline between"><h2>'+(timeManager()?'Time records':'My time records')+'</h2>'+(timeManager()?'<div class="inline"><button data-time-action="add" '+(timeBusy?'disabled':'')+'>+ Add missed entry</button><button data-time-action="export" '+(!timeLoaded||timeBusy?'disabled':'')+'>Export CSV</button></div>':'')+'</div>'+timeRangeForm()+'<div class="time-total"><span>Closed hours in selected period</span><strong>'+(timeLoaded?timeDuration(seconds)+' ('+timeHours(seconds)+' hours)':'—')+'</strong></div><p class="muted">Open shifts are shown but excluded from closed totals. For shifts crossing midnight, only time within the selected dates is counted.</p>'+(timeManager()&&grouped.size?'<div class="time-summary">'+[...grouped.values()].map(x=>'<div><strong>'+esc(x.name)+'</strong><span>'+timeDuration(x.seconds)+' · '+timeHours(x.seconds)+' h</span></div>').join('')+'</div>':'')+(!timeLoaded?'<p class="muted">'+(timeError?'Time records unavailable. Check dates or refresh.':'Loading records…')+'</p>':rows.length?'<div class="time-record-list">'+rows.map(e=>'<article class="time-record"><div><h3>'+esc(timeManager()?timeLabel(e):timeLocal(e.clock_in))+' <span class="pill '+(e.voided?'warn':e.clock_out?'ok':'')+'">'+(e.voided?'Voided':e.clock_out?'Closed':'Open')+'</span></h3><div class="time-punch-details"><span><small>Clock-in</small>'+esc(timeDate(e.clock_in))+'</span><span><small>Clock-out</small>'+esc(timeDate(e.clock_out))+'</span><span><small>Hours in period</small>'+(e.voided?'—':e.clock_out?timeDuration(e.period_seconds):'Open')+'</span></div>'+(e.last_reason?'<small class="muted">Last correction: '+esc(e.last_reason)+'</small>':'')+'</div>'+(timeManager()?'<div class="task-actions">'+(!e.voided?'<button data-time-action="edit" data-time-id="'+esc(e.id)+'">Correct</button><button data-time-action="void" data-time-id="'+esc(e.id)+'" class="danger">Void</button>':'')+'<button data-time-action="history" data-time-id="'+esc(e.id)+'">'+(timeAuditId===e.id?'Hide history':'History')+'</button></div>'+timeAuditMarkup(e.id):'')+'</article>').join('')+'</div>':'<p class="muted">No time entries for these dates.</p>')+'</section>'
}
function timePage(){
 if(!timeWorkspace())return header()+'<main class="dash"><h1>Management access required</h1><a href="/staff/timeclock/">My time clock</a></main>';
 if(!timeFrom)timeDefaultRange();
 return header()+'<main class="dash time-main"><div class="heading"><div><h1>'+(timeManager()?'Time clock management':'Time clock')+'</h1><p class="muted">'+(timeManager()?'Review employee punches, correct missed entries and export hours.':'Clock in when you begin work and clock out when you leave or take an unpaid break.')+'</p></div><div class="inline">'+(timeManager()?'<a class="task-open-link" href="/staff/timeclock/">My time clock</a>':identity?.role==='manager'?'<a class="task-open-link" href="/staff/timeclock/management/">Manage time records</a>':'')+'<button class="ghost" data-time-action="refresh" '+(timeBusy?'disabled':'')+'>Refresh</button></div></div>'+timeNoticeHtml()+(timeManager()?timeManagerStatus():timePersonalCard())+timeEditForm()+timeReportCard()+'</main>'
}
async function timeLoad(force=false){
 if(!identity||!sb||!timeWorkspace()||authMode!=='app'||(timeLoading&&!force)||(timeBusy&&!force))return;
 if(!timeFrom)timeDefaultRange();
 const epoch=authEpoch,req=++timeRequest,manager=timeManager(),who=identity.id;timeLoading=true;timeStatusReady=false;timeLoaded=false;
 try{
  let openQuery=sb.from('dales_time_entries').select('*').eq('voided',false).is('clock_out',null).order('clock_in');if(!manager)openQuery=openQuery.eq('employee_id',who);
  const {data:open,error:openError}=await openQuery;if(openError)throw openError;
  if(epoch!==authEpoch||req!==timeRequest||!timeWorkspace())return;timeOpen=open||[];timeStatusReady=true;
  let staff=[];if(manager){const {data,error}=await sb.rpc('dales_assignment_staff');if(error)throw error;if(epoch!==authEpoch||req!==timeRequest||!timeWorkspace())return;staff=data||[];timeStaff=staff}
  let rows=[],from=0;
  for(;;){let q=sb.rpc('dales_time_window',{p_from:timeFrom,p_through:timeThrough});if(!manager)q=q.eq('employee_id',who);let {data,error}=await q.range(from,from+499);if(error)throw error;rows.push(...data);if(data.length<500)break;from+=500}
  if(epoch!==authEpoch||req!==timeRequest||!timeWorkspace())return;timeRows=rows;timeOpen=open||[];timeStaff=staff;timeLoaded=true;timeError='';
 }catch(e){if(epoch!==authEpoch||req!==timeRequest)return;timeRows=[];timeLoaded=false;timeError=e.message||'Unable to retrieve clock records.'}
 finally{if(epoch===authEpoch&&req===timeRequest){timeLoading=false;if(timeWorkspace())render()}}
}
async function timeWrite(rpc,args,notice,after){
 if(timeBusy||!timeWorkspace()||!identity)return;const epoch=authEpoch;timeBusy=true;timeNotice='';timeError='';render();
 try{const {error}=await sb.rpc(rpc,args);if(error)throw error;if(epoch!==authEpoch)return;after?.();timeNotice=notice;await timeLoad(true)}
 catch(e){if(epoch===authEpoch){timeError=e.message||'Unable to save time record.';await timeLoad(true);if(epoch===authEpoch)timeError=e.message||'Unable to save time record.'}}
 finally{if(epoch===authEpoch){timeBusy=false;if(timeWorkspace())render()}}
}
function timeCaptureEdit(){if(!timeEdit)return;timeEdit.start=$('#timeEditIn')?.value||'';timeEdit.end=$('#timeEditOut')?.value||'';timeEdit.reason=$('#timeEditReason')?.value||'';if(!timeEdit.id)timeEdit.employee=$('#timeEditEmployee')?.value||''}
function timeExport(){
 if(!timeManager()||!timeLoaded)return;
 const cell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 let rows=[['Employee','Clock in (Pacific)','Clock out (Pacific)','Status','Closed hours in period','Correction reason'],...timeRowsFiltered().map(e=>[timeLabel(e),timeDate(e.clock_in),timeDate(e.clock_out),e.voided?'Voided':e.clock_out?'Closed':'Open',e.voided||!e.clock_out?'':timeHours(e.period_seconds),e.last_reason])];
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='Dales_Time_Records_'+timeFrom+'_to_'+timeThrough+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)
}
app.addEventListener('input',e=>{if(timeManager()&&e.target.closest('#timeEditForm'))timeCaptureEdit()});
app.addEventListener('change',e=>{if(timeManager()&&e.target.closest('#timeEditForm'))timeCaptureEdit()});
app.addEventListener('submit',e=>{
 if(!timeWorkspace())return;
 if(e.target.id==='timeRangeForm'){e.preventDefault();timeFrom=$('#timeFrom').value;timeThrough=$('#timeThrough').value;if(timeManager())timeEmployee=$('#timeEmployee').value;timeAuditId='';timeAudit=null;timeNotice='';timeLoad(true);return}
 if(e.target.id==='timeEditForm'){e.preventDefault();if(!timeManager()||!timeEdit||timeBusy)return;timeCaptureEdit();let d=timeEdit;timeWrite('dales_time_adjust',{p_action:d.id?'edit':'add',p_entry_id:d.id||null,p_employee_id:d.employee||null,p_clock_in:d.start,p_clock_out:d.end||null,p_revision:d.revision||null,p_reason:d.reason},'Time record updated.',()=>{timeEdit=null;timeAuditId='';timeAudit=null})}
});
app.addEventListener('click',async e=>{
 let b=e.target.closest('[data-time-action]');if(!b||!timeWorkspace()||timeBusy)return;let act=b.dataset.timeAction;
 if(act==='refresh'){timeNotice='';timeLoad(true);return}
 if(act==='clock_in'||act==='clock_out'){if(view!=='timeclock'||!timeStatusReady||timeLoading)return;timeWrite('dales_time_punch',{p_action:act},act==='clock_in'?'Clocked in successfully.':'Clocked out successfully.');return}
 if(!timeManager())return;
 if(act==='export'){timeExport();return}
 if(act==='discard'){timeEdit=null;render();return}
 if(act==='add'){timeEdit={id:null,employee:'',start:'',end:'',reason:''};render();$('#timeEditForm')?.scrollIntoView({block:'start'});return}
 let row=timeRows.find(x=>x.id===b.dataset.timeId)||timeOpen.find(x=>x.id===b.dataset.timeId);if(!row)return;
 if(act==='edit'&&!row.voided){timeEdit={id:row.id,employee:row.employee_id,name:row.employee_label,start:timeLocal(row.clock_in,true),end:timeLocal(row.clock_out,true),reason:'',revision:row.revision};render();$('#timeEditForm')?.scrollIntoView({block:'start'});return}
 if(act==='void'&&!row.voided){let reason=prompt('Reason for voiding this time record (retained in audit history):');if(!reason?.trim())return;if(!confirm('Void this time record? It will be excluded from totals but retained in history.'))return;timeWrite('dales_time_adjust',{p_action:'void',p_entry_id:row.id,p_employee_id:null,p_clock_in:null,p_clock_out:null,p_revision:row.revision,p_reason:reason.trim()},'Time record voided.',()=>{timeEdit=null});return}
 if(act==='history'){if(timeAuditId===row.id){timeAuditId='';timeAudit=null;render();return}timeAuditId=row.id;timeAudit=null;render();let epoch=authEpoch;try{let {data,error}=await sb.from('dales_time_audit').select('*').eq('entry_id',row.id).order('occurred_at',{ascending:false}).limit(250);if(error)throw error;if(epoch!==authEpoch||timeAuditId!==row.id)return;timeAudit=data||[]}catch(err){if(epoch!==authEpoch||timeAuditId!==row.id)return;timeAudit=err.message||'Unable to load audit history.'}if(epoch===authEpoch&&timeWorkspace())render()}
});
window.addEventListener('focus',()=>{if(timeWorkspace()&&!timeEdit)timeLoad()});
setInterval(()=>{if(timeWorkspace()&&view==='timeclock'){let el=$('#timeLiveClock');if(el)el.textContent=new Date().toLocaleTimeString('en-US',{timeZone,hour:'numeric',minute:'2-digit',second:'2-digit'});let elapsed=$('#timeElapsed'),entry=timeOpen.find(e=>e.employee_id===identity?.id);if(elapsed&&entry)elapsed.textContent=timeDuration(timeElapsed(entry))}},1000);
setInterval(()=>{if(timeWorkspace()&&!document.hidden&&!timeEdit&&!document.activeElement?.closest('#timeRangeForm'))timeLoad()},30000);
