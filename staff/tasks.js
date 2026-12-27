/* Private inspection assignments. Writes go through permission-checked RPCs. */
let taskRows=[],taskStaff=[],taskLoaded=false,taskLoading=false,taskBusy=false,taskError='',taskNotice='',taskFilter='all',taskRequest=0,taskDrafts={},taskReassign={};
const taskReset=()=>{taskRequest++;taskRows=[];taskStaff=[];taskLoaded=false;taskLoading=false;taskBusy=false;taskError='';taskNotice='';taskFilter='all';taskDrafts={};taskReassign={};taskNotificationReset();taskDeepLinkTarget='';taskTrackReset();if(new URLSearchParams(location.search).get('mine')==='1')taskFilter='mine'};
const taskManager=()=>identity?.role==='manager';
const taskManageSpace=()=>taskManager()&&view==='assign';
const taskWorkspace=()=>view==='tasks'||taskManageSpace()||(view==='tracking'&&taskManager());
const taskNames={assigned:'Assigned',in_progress:'In progress',completed:'Completed',cancelled:'Cancelled'};
const taskDisabled=()=>taskBusy?' disabled':'';
function taskDraft(scope){return taskDrafts[scope]||=({inspection:scope==='assign'?(new URLSearchParams(location.search).get('inspection')||''):scope,assignee:'',title:''})}
function taskOptions(selected){return '<option value="">Choose staff member…</option>'+taskStaff.map(u=>'<option value="'+esc(u.id)+'" '+(u.id===selected?'selected':'')+'>'+esc(u.name)+(u.role==='manager'?' (manager)':'')+'</option>').join('')}
function taskVehicle(id){return records.find(r=>r.id===id)}
function taskForm(scope){
 if(!taskManageSpace()||!taskLoaded||scope!=='assign')return '';
 const d=taskDraft(scope),saved=records.filter(r=>revisions[r.id]>0);
 if(!loaded)return '<p class="muted">Load saved vehicle records before assigning work.</p>';
 if(!taskStaff.length)return '<p class="muted">No active confirmed staff accounts are available to assign.</p>';
 return '<form class="task-form" data-task-form="'+esc(scope)+'">'+(scope==='assign'?'<label>Vehicle<select data-task-field="inspection" required'+taskDisabled()+'><option value="">Choose a saved inspection…</option>'+saved.map(r=>'<option value="'+esc(r.id)+'" '+(r.id===d.inspection?'selected':'')+'>'+esc(title(r)+' · Stock '+(r.v.stock||'—'))+'</option>').join('')+'</select></label>':'')+'<label>Assign to<select data-task-field="assignee" required'+taskDisabled()+'>'+taskOptions(d.assignee)+'</select></label><label>Task (optional)<input maxlength="250" data-task-field="title" placeholder="Leave blank for entire inspection" value="'+esc(d.title)+'"'+taskDisabled()+'></label><button class="primary" type="submit"'+taskDisabled()+'>Assign work</button></form><p class="muted task-help">Leave the task description blank to assign the full inspection, or enter a specific repair or check.</p>'
}
function taskRow(t,scope){
 const r=taskVehicle(t.inspection_id),active=['assigned','in_progress'].includes(t.status),management=scope==='assign'&&taskManageSpace(),canAct=management||t.assigned_to===identity?.id,list=scope==='assign'||scope==='tasks';
 const button=(s,label)=>'<button data-task="status" data-task-id="'+esc(t.id)+'" data-status="'+s+'"'+taskDisabled()+'>'+label+'</button>';
 const name=taskStaff.find(u=>u.id===t.assigned_to)?.name||t.assigned_label;
 return '<div id="task-row-'+esc(t.id)+'" class="task-row'+(taskDeepLinkTarget===t.id?' task-target':'')+'" tabindex="-1"><div class="task-info"><h3>'+esc(t.title)+' <span class="pill '+(t.status==='completed'?'ok':active?'warn':'')+'">'+taskNames[t.status]+'</span></h3>'+(list?'<p>'+esc(r?title(r)+' · Stock '+(r.v.stock||'—'):'Vehicle identification not loaded')+'</p>':'')+'<small>Assigned to '+esc(name)+(management&&!taskStaff.some(u=>u.id===t.assigned_to)?' (account unavailable)':'')+'</small></div><div class="task-actions">'+(list?'<a class="task-open-link" href="/staff/checkin/?task='+encodeURIComponent(t.id)+'">Open inspection →</a>':'')+(canAct&&t.status==='assigned'?button('in_progress','Start'):'')+(canAct&&active?button('completed','Complete task'):'')+(management&&t.status==='completed'?button('assigned','Reopen'):'')+(management&&active?button('cancelled','Cancel assignment'):'')+'</div>'+(management&&active?'<div class="task-reassign"><label>Reassign to <select data-task-reassign="'+esc(t.id)+'"'+taskDisabled()+'>'+taskOptions(taskReassign[t.id]||'')+'</select></label><button data-task="reassign" data-task-id="'+esc(t.id)+'"'+taskDisabled()+'>Reassign</button></div>':'')+'</div>'
}
function taskPanel(scope){
 if(scope==='tracking')return taskTrackingPanel();
 const management=scope==='assign'&&taskManageSpace(),personal=scope==='tasks',list=management||personal;
 let rows=taskRows.filter(t=>t.status!=='cancelled'&&(list?true:t.inspection_id===scope)&&(personal||management&&taskFilter==='mine'?t.assigned_to===identity?.id:true));
 let active=rows.filter(t=>t.status!=='completed'),done=rows.filter(t=>t.status==='completed');
 const filter=management?'<div class="task-filters"><button data-task="filter" data-filter="all" class="'+(taskFilter==='all'?'primary':'')+'">All assigned tasks</button><button data-task="filter" data-filter="mine" class="'+(taskFilter==='mine'?'primary':'')+'">My assigned tasks</button></div>':'';
 return '<div class="inline between"><h2>'+(management?'Assign work':personal?'Assigned tasks':'Inspection assignments')+'</h2><button data-task="refresh" class="ghost"'+taskDisabled()+'>Refresh</button></div>'+
 (taskError?'<p class="info alert" role="alert">'+esc(taskError)+'</p>':'')+(taskNotice?'<p class="info" role="status">'+esc(taskNotice)+'</p>':'')+
 (!taskLoaded?'<p class="muted">'+(taskError?'Assignments could not be loaded. Use Refresh to retry.':'Loading assignments…')+'</p>':(management?taskForm(scope)+'<div class="task-management-list-head"><h2>Assigned tasks</h2>'+filter+'</div>':'')+
 '<div class="task-list">'+(active.length?active.map(t=>taskRow(t,scope)).join(''):'<p class="muted">No open assignments'+(personal||taskFilter==='mine'?' for you':'')+'.</p>')+'</div>'+
 (done.length?'<details class="task-completed"><summary>Completed assignments ('+done.length+')</summary>'+done.map(t=>taskRow(t,scope)).join('')+'</details>':''))
}
function taskWorkspacePage(){
 if(view==='tracking')return taskTrackingPage();
 if(['assign','tracking'].includes(view)&&!taskManager())return header()+'<main class="dash"><section class="card"><h1>Access not authorized</h1><p class="muted">Staff management permission required.</p><a href="/staff/tasks/">View assigned tasks</a></section></main>';
 let management=taskManageSpace();
 return header()+'<main class="dash task-workspace"><div class="heading"><div><h1>'+(management?'Assign tasks':'My assigned tasks')+'</h1><p class="muted">'+(management?'Assign inspections and individual repairs to staff. Manage all current assignments here.':'Review your work and open the related vehicle inspection.')+'</p></div>'+(management?'<div class="inline"><a class="task-open-link" href="/staff/tasks/tracking/">Assignment tracking</a><a class="task-open-link" href="/staff/tasks/">View my assigned tasks</a></div>':taskManager()?'<a class="task-open-link" href="/staff/tasks/assign/">Assign tasks</a>':'')+'</div>'+(cloudError?'<div class="info alert" role="alert">'+esc(cloudError)+'</div>':'')+taskSection(management?'assign':'tasks')+'</main>'
}
function taskSection(scope){return '<section class="card task-panel" id="taskPanel" data-task-scope="'+esc(scope)+'">'+taskPanel(scope)+'</section>'}
function taskMount(){let panel=document.querySelector('#taskPanel');if(panel){let focused=panel.contains(document.activeElement);if(!focused||taskBusy)panel.innerHTML=taskPanel(panel.dataset.taskScope)}}
async function loadTasks(force=false){
 if(!identity||!sb||!['home','tasks','assign','tracking'].includes(view)||(view==='home'&&!new URLSearchParams(location.search).has('task'))||(['assign','tracking'].includes(view)&&!taskManager())||(taskLoading&&!force)||(taskBusy&&!force))return;
 const epoch=authEpoch,request=++taskRequest;taskLoading=true;
 try{
  let rows=[],from=0;
  for(;;){let q=sb.from('dales_inspection_tasks').select('*');if(view==='home')q=q.eq('id',new URLSearchParams(location.search).get('task'));else if(view!=='tracking')q=q.neq('status','cancelled');if(view==='tasks')q=q.eq('assigned_to',identity.id);const {data,error}=await q.order('updated_at',{ascending:false}).order('id').range(from,from+499);if(error)throw error;rows.push(...data);if(data.length<500)break;from+=500}
  let staff=[];if(taskManageSpace()||view==='tracking'&&taskManager()){const {data,error}=await sb.rpc('dales_assignment_staff');if(error)throw error;staff=data||[]}
  if(epoch!==authEpoch||request!==taskRequest)return;taskRows=rows;taskStaff=staff;taskLoaded=true;taskError='';taskOpenFromLink();
 }catch(e){if(epoch!==authEpoch||request!==taskRequest)return;taskError=e.message||'Unable to load assignments.'}
 finally{if(epoch===authEpoch&&request===taskRequest){taskLoading=false;taskMount()}}
}
async function taskWrite(rpc,args,success,after){
 if(taskBusy||!identity||!taskWorkspace())return;let epoch=authEpoch;taskBusy=true;taskNotice='';taskError='';taskMount();
 try{const {error}=await sb.rpc(rpc,args);if(error)throw error;if(epoch!==authEpoch)return;after?.();taskNotice=success;await Promise.all([loadTasks(true),taskNotificationLoad(true)])}
 catch(e){if(epoch!==authEpoch)return;taskError=e.message||'Assignment could not be saved.'}
 finally{if(epoch===authEpoch){taskBusy=false;taskMount()}}
}
app.addEventListener('input',e=>{let el=e.target,form=el.closest('[data-task-form]');if(form&&el.dataset.taskField)taskDraft(form.dataset.taskForm)[el.dataset.taskField]=el.value;if(el.dataset.taskReassign)taskReassign[el.dataset.taskReassign]=el.value});
app.addEventListener('change',e=>{let el=e.target,form=el.closest('[data-task-form]');if(form&&el.dataset.taskField)taskDraft(form.dataset.taskForm)[el.dataset.taskField]=el.value;if(el.dataset.taskReassign)taskReassign[el.dataset.taskReassign]=el.value});
app.addEventListener('submit',e=>{let form=e.target.closest('[data-task-form]');if(!form)return;e.preventDefault();if(!taskManageSpace()||taskBusy)return;
 let scope=form.dataset.taskForm,d=taskDraft(scope),desc=d.title.trim(),id=d.inspection;
 if(!id||!d.assignee||!revisions[id]){taskError='Choose a saved inspection and a staff member.';document.activeElement?.blur();taskMount();return}
 document.activeElement?.blur();taskWrite('dales_task_assign',{p_inspection_id:id,p_assignee:d.assignee,p_kind:desc?'task':'inspection',p_title:desc,p_task_id:null,p_revision:null},'Work assigned.',()=>{delete taskDrafts[scope]})
});
app.addEventListener('click',e=>{
 let b=e.target.closest('[data-task]');if(!b||!identity||taskBusy||!taskWorkspace())return;
 let act=b.dataset.task,t=taskRows.find(x=>x.id===b.dataset.taskId);
 b.blur();if(act==='refresh'){taskNotice='';if(taskWorkspace())refreshCloud();else loadTasks();return}
 if(act==='filter'){taskFilter=b.dataset.filter;taskMount();return}
 if(!t)return;
 if(act==='status'){let status=b.dataset.status;if(!taskManageSpace()&&(t.assigned_to!==identity.id||!['in_progress','completed'].includes(status)))return;if(status==='cancelled'&&!confirm('Cancel this assignment? The inspection itself will not be deleted.'))return;taskWrite('dales_task_status',{p_id:t.id,p_revision:t.revision,p_status:status},'Assignment updated.')}
 if(act==='reassign'&&taskManageSpace()){let assignee=taskReassign[t.id];if(!assignee){taskError='Choose the staff member to reassign to.';taskMount();return}taskWrite('dales_task_assign',{p_inspection_id:t.inspection_id,p_assignee:assignee,p_kind:t.kind,p_title:t.title,p_task_id:t.id,p_revision:t.revision},'Work reassigned.',()=>delete taskReassign[t.id])}
});

function taskSavedUI(){}

/* Sign-in and ongoing in-app reminders, only for the authenticated assignee. */
let taskNotificationRows=[],taskNotificationCount=0,taskNotificationError=false,taskNotificationBusy=false,taskNotificationRequest=0,taskDeepLinkTarget='';
function taskNotificationReset(){taskNotificationRequest++;taskNotificationRows=[];taskNotificationCount=0;taskNotificationError=false;taskNotificationBusy=false}
function taskNotificationMarkup(){
 if(taskNotificationError)return '<div class="task-notification-error" role="status">Could not check your assigned work. <button data-task-notification-retry>Retry</button></div>';
 if(!taskNotificationCount)return '';
 let n=taskNotificationCount;
 return '<div class="task-notification-head"><div><h2><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg> You have '+n+' open assignment'+(n===1?'':'s')+'</h2><p>Your assigned inspections and tasks are ready to review.</p></div><a class="task-notification-all" href="/staff/tasks/">View assigned tasks</a></div><div class="task-notification-list">'+taskNotificationRows.map(t=>'<div class="task-notification-item"><div><strong>'+esc(t.title)+'</strong>'+(t.vehicle?'<span>'+esc(t.vehicle)+'</span>':'')+'<small>'+esc(taskNames[t.status])+'</small></div><a href="/staff/checkin/?task='+encodeURIComponent(t.id)+'">View assignment <span aria-hidden="true">→</span></a></div>').join('')+'</div>'+(n>taskNotificationRows.length?'<p class="task-notification-more">+'+(n-taskNotificationRows.length)+' more open assignments</p>':'');
}
function taskNotificationSection(){
 if(view==='tasks'||view==='edit')return '';const html=taskNotificationMarkup();return '<section id="taskNotifications" class="task-notifications" aria-label="Your task notifications" aria-live="polite" '+(!html?'hidden':'')+'>'+html+'</section>';
}
function taskNotificationMount(){let el=document.querySelector('#taskNotifications');if(!el)return;let html=taskNotificationMarkup();if(el.innerHTML!==html&&!el.contains(document.activeElement))el.innerHTML=html;el.hidden=!html}
async function taskNotificationLoad(force=false){
 if(!identity||!sb||authMode!=='app'||(taskNotificationBusy&&!force))return;
 const epoch=authEpoch,user=identity.id,request=++taskNotificationRequest;taskNotificationBusy=true;
 try{
  const {data,count,error}=await sb.from('dales_inspection_tasks').select('id,inspection_id,title,status,updated_at',{count:'exact'}).eq('assigned_to',user).in('status',['assigned','in_progress']).order('status').order('updated_at',{ascending:false}).order('id').limit(5);
  if(error)throw error;let rows=data||[];
  if(rows.length){const ids=[...new Set(rows.map(t=>t.inspection_id))];const {data:vehicles,error:vehicleError}=await sb.from('dales_inspections').select('id,payload').in('id',ids).eq('deleted',false);if(!vehicleError){let map=new Map((vehicles||[]).map(r=>[r.id,r.payload]));rows=rows.map(t=>{let r=map.get(t.inspection_id);return {...t,vehicle:r?[r.v?.year,r.v?.make,r.v?.model].filter(Boolean).join(' ')+(r.v?.stock?' · Stock '+r.v.stock:''):''}})}}
  if(epoch!==authEpoch||identity?.id!==user||request!==taskNotificationRequest)return;
  taskNotificationRows=rows;taskNotificationCount=count??rows.length;taskNotificationError=false;
 }catch(e){if(epoch!==authEpoch||request!==taskNotificationRequest)return;taskNotificationError=true;taskNotificationRows=[];taskNotificationCount=0}
 finally{if(epoch===authEpoch&&request===taskNotificationRequest){taskNotificationBusy=false;taskNotificationMount()}}
}
function taskOpenFromLink(){
 if(view!=='home'||!loaded||!identity)return;
 const url=new URL(location.href),id=url.searchParams.get('task');
 if(!id)return;
 const t=taskRows.find(t=>t.id===id&&(taskManager()||t.assigned_to===identity.id)&&(taskManager()||['assigned','in_progress','completed'].includes(t.status)));
 const r=t&&records.find(r=>r.id===t.inspection_id);
 taskTrackReturn=taskManager()&&url.searchParams.get('from')==='tracking';url.searchParams.delete('task');url.searchParams.delete('from');history.replaceState(null,'',url.pathname+url.search+url.hash);
 if(!r){message='This assignment is no longer available to you. Use View assigned tasks to review current work.';render();return}
 taskDeepLinkTarget=t.id;current=r;view='edit';message='';render();
 window.scrollTo(0,0)
}
app.addEventListener('click',e=>{if(e.target.closest('[data-task-notification-retry]')){document.activeElement?.blur();taskNotificationLoad(true)}});
window.addEventListener('focus',()=>{taskNotificationLoad();if(taskWorkspace())refreshCloud()});
window.addEventListener('online',()=>taskNotificationLoad());
setInterval(()=>{if(!document.hidden){taskNotificationLoad();if(taskWorkspace()&&!document.querySelector('#taskPanel')?.contains(document.activeElement))refreshCloud()}},30000);

/* Navigation only: no assignment UI is embedded in the inspection editor. */
function taskInspectionReturn(){let t=taskRows.find(t=>t.id===taskDeepLinkTarget&&t.inspection_id===current?.id);if(!t)return '';let path=taskTrackReturn&&taskManager()?'/staff/tasks/tracking/':taskManager()&&t.assigned_to!==identity?.id?'/staff/tasks/assign/':'/staff/tasks/';return '<a class="navlink" href="'+path+'">Back to assigned tasks</a>'}

/* Managers can monitor the current assignment snapshot and the immutable event history. */
let taskTrackStatus='all',taskTrackEmployee='all',taskTrackSearch='',taskTrackHistory={},taskTrackOpen='',taskTrackReturn=false;
function taskTrackReset(){taskTrackStatus='all';taskTrackEmployee='all';taskTrackSearch='';taskTrackHistory={};taskTrackOpen='';taskTrackReturn=false}
const taskTrackDate=x=>x?new Date(x).toLocaleString('en-US',{timeZone:'America/Los_Angeles',dateStyle:'short',timeStyle:'short'}):'—';
function taskTrackingPanel(){
 if(!taskManager())return '';
 const counts=Object.fromEntries(Object.keys(taskNames).map(s=>[s,taskRows.filter(t=>t.status===s).length]));
 let names=new Map(taskStaff.map(s=>[s.id,s.name]));taskRows.forEach(t=>{if(!names.has(t.assigned_to))names.set(t.assigned_to,t.assigned_label)});
 let query=taskTrackSearch.trim().toLowerCase(),rows=taskRows.filter(t=>{let r=taskVehicle(t.inspection_id);return (taskTrackStatus==='all'||t.status===taskTrackStatus)&&(taskTrackEmployee==='all'||t.assigned_to===taskTrackEmployee)&&(!query||[t.title,t.assigned_label,r?title(r):'',r?.v?.stock,r?.v?.vin].join(' ').toLowerCase().includes(query))});
 let stats='<div class="tracking-stats">'+Object.entries(taskNames).map(([k,n])=>'<button class="stat tracking-stat '+(taskTrackStatus===k?'tracking-selected':'')+'" data-track-filter="'+k+'"><small>'+esc(n)+'</small><strong>'+counts[k]+'</strong></button>').join('')+'</div>';
 let filters='<form class="tracking-filters" id="taskTrackFilter"><label>Employee<select id="trackEmployee"><option value="all">All employees</option>'+[...names.entries()].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,name])=>'<option value="'+esc(id)+'" '+(taskTrackEmployee===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><label>Status<select id="trackStatus"><option value="all">All statuses</option>'+Object.entries(taskNames).map(([k,n])=>'<option value="'+k+'" '+(taskTrackStatus===k?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label><label>Search vehicle or task<input id="trackSearch" value="'+esc(taskTrackSearch)+'" placeholder="Stock #, vehicle, task"></label><button class="primary" type="submit">Apply filters</button><button type="button" data-track-reset>Clear</button></form>';
 const list=rows.map(t=>{let r=taskVehicle(t.inspection_id),history=taskTrackHistory[t.id];let detail=taskTrackOpen===t.id?'<div class="tracking-history"><h3>Assignment history</h3>'+(history===undefined?'<p class="muted">Loading history…</p>':typeof history==='string'?'<p class="error">'+esc(history)+'</p>':history.length?history.map(e=>'<div class="tracking-event"><strong>'+esc(e.action)+'</strong><span>'+esc(taskTrackDate(e.occurred_at))+' · '+esc(e.actor_label)+'</span><small>'+esc(e.previous_assignee&&e.previous_assignee!==e.new_assignee?e.previous_assignee+' → '+e.new_assignee:e.new_assignee)+'</small></div>').join(''):'<p class="muted">No historical events recorded yet. Tracking began when this feature was enabled.</p>')+'</div>':'';
 return '<article class="tracking-row"><div><h3>'+esc(t.title)+' <span class="pill '+(t.status==='completed'?'ok':t.status==='cancelled'?'':'warn')+'">'+taskNames[t.status]+'</span></h3><p>'+esc(r?title(r)+' · Stock '+(r.v.stock||'—'):'Vehicle information unavailable')+'</p><strong>'+esc(names.get(t.assigned_to)||t.assigned_label)+'</strong><div class="tracking-dates"><small>Created: '+esc(taskTrackDate(t.created_at))+'</small><small>Last update: '+esc(taskTrackDate(t.updated_at))+'</small>'+(t.completed_at?'<small>Completed: '+esc(taskTrackDate(t.completed_at))+'</small>':'')+'</div></div><div class="task-actions">'+(r?'<a class="task-open-link" href="/staff/checkin/?task='+encodeURIComponent(t.id)+'&amp;from=tracking">Open inspection →</a>':'')+'<button data-track-history="'+esc(t.id)+'">'+(taskTrackOpen===t.id?'Hide history':'History')+'</button></div>'+detail+'</article>'}).join('');
 return '<div class="inline between"><h2>Assignment overview</h2><button data-task="refresh" class="ghost">Refresh</button></div>'+(taskError?'<p class="info alert" role="alert">'+esc(taskError)+'</p>':'')+(!taskLoaded?'<p class="muted">Loading assignment records…</p>':stats+filters+'<h2 class="tracking-list-title">Assignments ('+rows.length+')</h2>'+(list||'<p class="muted">No assignments match these filters.</p>'));
}
function taskTrackingPage(){if(!taskManager())return header()+'<main class="dash"><h1>Management access required</h1><a href="/staff/tasks/">My assigned tasks</a></main>';return header()+'<main class="dash"><div class="heading"><div><h1>Assignment tracking</h1><p class="muted">Monitor technician workload and progress, including completed and cancelled work. All times are Pacific.</p></div><a class="task-open-link" href="/staff/tasks/assign/">Assign tasks</a></div>'+(cloudError?'<div class="info alert">'+esc(cloudError)+'</div>':'')+taskSection('tracking')+'</main>'}
function taskTrackApply(){taskTrackEmployee=$('#trackEmployee')?.value||'all';taskTrackStatus=$('#trackStatus')?.value||'all';taskTrackSearch=$('#trackSearch')?.value||'';document.activeElement?.blur();taskMount()}
app.addEventListener('submit',e=>{if(e.target.id==='taskTrackFilter'){e.preventDefault();if(taskManager()&&view==='tracking')taskTrackApply()}});
app.addEventListener('click',async e=>{
 if(view!=='tracking'||!taskManager())return;
 let b=e.target.closest('[data-track-filter],[data-track-reset],[data-track-history]');if(!b)return;b.blur();
 if(b.dataset.trackFilter){taskTrackStatus=b.dataset.trackFilter;taskMount();return}
 if(b.hasAttribute('data-track-reset')){taskTrackEmployee='all';taskTrackStatus='all';taskTrackSearch='';taskMount();return}
 let id=b.dataset.trackHistory;if(taskTrackOpen===id){taskTrackOpen='';taskMount();return}
 taskTrackOpen=id;delete taskTrackHistory[id];taskMount();const epoch=authEpoch;
 try{const {data,error}=await sb.from('dales_task_history').select('*').eq('task_id',id).order('occurred_at',{ascending:false}).limit(250);if(error)throw error;if(epoch!==authEpoch)return;taskTrackHistory[id]=data||[]}
 catch(e){if(epoch!==authEpoch)return;taskTrackHistory[id]=e.message||'Unable to load history.'}if(epoch===authEpoch)taskMount()
});
