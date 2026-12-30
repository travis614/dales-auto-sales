
const clockPositionNames={unassigned:'Not assigned',technician:'Technician',yard_hand:'Yard hand',sales_staff:'Sales staff',lube_tech:'Lube tech',sales_specialist:'Sales specialist',salary:'Salary (no personal time clock)'};
const clockPositionLabel=p=>clockPositionNames[p]||clockPositionNames.unassigned;
function clockPositionOptions(position,includeUnassigned=true){return Object.entries(clockPositionNames).filter(([k])=>includeUnassigned||k!=='unassigned').map(([k,v])=>'<option value="'+k+'" '+(position===k?'selected':'')+'>'+esc(v)+'</option>').join('')}
async function staffWithPositions(){const rows=(await adminRequest({action:'list'})).staff||[];const {data,error}=await sb.rpc('dales_clock_positions');if(error)throw error;const m=new Map((data||[]).map(s=>[s.email.toLowerCase(),s.position]));return rows.map(s=>({...s,position:m.get(s.email.toLowerCase())||'unassigned'}))}
async function staffSetPosition(email,position){const {error}=await sb.rpc('dales_clock_set_position',{p_email:email,p_position:position});if(error)throw error;if(identity?.email?.toLowerCase()===email.toLowerCase())identity.position=position}
/* Manager-only administration and self-service profile. Backend is authoritative. */
let staffRows=null,staffBusy=false,staffMessage='',staffNoticeKind='',profileMessage='',profileKind='',profileBusy=false;
function notification(msg,kind='ok'){return msg?'<div class="info '+(kind==='error'?'alert':'')+'" role="status">'+esc(msg)+'</div>':''}
function profilePage(){
 const p=identity?.profile||{};
 return header()+'<main class="settings-main"><div class="heading"><div><h1>My profile</h1><p class="muted">Manage your staff information and password.</p></div></div>'+notification(profileMessage,profileKind)+
 '<section class="card"><h2>Profile information</h2><form id="profileForm" class="settings-form"><div class="grid two"><div><label for="profileName">Full name</label><input id="profileName" maxlength="100" autocomplete="name" required value="'+esc(p.full_name||'')+'"></div><div><label for="profilePhone">Work phone</label><input id="profilePhone" type="tel" maxlength="40" autocomplete="tel" value="'+esc(p.phone||'')+'"></div><div><label for="profileTitle">Job title</label><input id="profileTitle" maxlength="80" value="'+esc(p.job_title||'')+'"></div><div><label>Sign-in email</label><input readonly value="'+esc(identity.email)+'"></div><div><label>Access role</label><input readonly value="'+esc(staffRoleLabel())+'"></div></div><button class="primary" type="submit" '+(profileBusy?'disabled':'')+'>Save profile</button><p class="muted">Contact management if your sign-in email or access role needs to change.</p></form></section>'+
 '<section class="card"><h2>Change password</h2><form id="profilePasswordForm" class="settings-form"><div class="grid two"><div class="field"><label for="oldPassword">Current password</label><input id="oldPassword" type="password" autocomplete="current-password" required></div><div class="field"><label for="changedPassword">New password</label><input id="changedPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div><div class="field"><label for="repeatPassword">Confirm new password</label><input id="repeatPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div></div><button class="primary" type="submit" '+(profileBusy?'disabled':'')+'>Update password</button><p class="muted">Choose at least 12 characters and do not reuse another account’s password.</p></form></section></main>';
}
function managementPage(){
 if(identity?.role!=='manager')return header()+'<main class="settings-main"><section class="card"><h1>Management access required</h1><p class="muted">Only authorized managers can administer staff accounts.</p><a class="navlink" href="/staff/">Return to staff portal</a></section></main>';
 return header()+'<main class="settings-main"><div class="heading"><div><h1>Staff management</h1><p class="muted">Create employee accounts, resend setup emails and manage access.</p></div><div class="inline"><a class="task-open-link" href="/staff/tasks/assign/">Assign tasks</a><a class="task-open-link" href="/staff/tasks/tracking/">Assignment tracking</a><a class="task-open-link" href="/staff/timeclock/management/">Time clock management</a><button class="ghost" data-admin="refresh" '+(staffBusy?'disabled':'')+'>Refresh</button></div></div>'+notification(staffMessage,staffNoticeKind)+
 '<section class="card"><h2>Add staff member</h2><form id="staffAddForm" class="settings-form"><div class="grid two"><div><label for="accountMethod">Account setup</label><select id="accountMethod"><option value="create">Create with temporary password</option><option value="invite">Send email invitation</option><option value="add_existing">Authorize existing account</option></select></div><div><label for="addRole">Access role</label><select id="addRole"><option value="technician">Employee (standard access)</option><option value="time_manager">Time Clock Manager (no account access)</option><option value="manager">Full Manager</option></select></div><div><label for="addPosition">Position (time clock rules)</label><select id="addPosition" required><option value="">Select position</option>'+clockPositionOptions('',false)+'</select></div><div><label for="addName">Full name</label><input id="addName" maxlength="100" autocomplete="off" placeholder="Employee name"></div><div><label for="addEmail">Employee email</label><input id="addEmail" type="email" maxlength="254" autocomplete="off" required></div><div id="temporaryPasswordFields" class="field wide"><label for="addPassword">Temporary password (12+ characters)</label><input id="addPassword" type="password" minlength="12" maxlength="128" autocomplete="new-password" required><label class="confirm-label"><input type="checkbox" id="verifiedEmail" required> I have verified this employee’s identity and email address.</label><p class="muted">Share the temporary password privately and ask the employee to change it in My profile after signing in.</p></div></div><p id="inviteHelp" class="muted" hidden>An email invitation requires working Supabase email delivery and the staff redirect URL.</p><button class="primary" type="submit" '+(staffBusy?'disabled':'')+'>Add staff member</button></form></section>'+
 '<section class="card"><div class="inline between"><h2>Authorized staff</h2><span class="pill">'+(staffRows?staffRows.filter(s=>s.enabled).length+' active':'Loading')+'</span></div>'+(staffRows===null?'<p class="muted">Loading staff accounts…</p>':!staffRows.length?'<p class="muted">No staff entries returned.</p>':'<div class="tablewrap"><table class="staff-table"><thead><tr><th>Employee</th><th>Access role</th><th>Position / clock-in</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+staffRows.map(s=>{let own=s.email.toLowerCase()===identity.email.toLowerCase();return '<tr><td><strong>'+esc(s.name||s.email)+'</strong><small class="staff-detail">'+esc(s.email)+'</small>'+(s.job_title?'<small class="staff-detail">'+esc(s.job_title)+'</small>':'')+'</td><td>'+(own?esc(staffRoleLabel())+' <small>(you)</small>':'<select aria-label="Role for '+esc(s.email)+'" data-role-email="'+esc(s.email)+'"><option value="technician" '+(s.role==='technician'?'selected':'')+'>Employee</option><option value="time_manager" '+(s.role==='time_manager'?'selected':'')+'>Time Clock Manager</option><option value="manager" '+(s.role==='manager'?'selected':'')+'>Full Manager</option></select>')+'</td><td><select aria-label="Clock position for '+esc(s.email)+'" data-position-email="'+esc(s.email)+'">'+clockPositionOptions(s.position)+'</select><small class="staff-detail">'+(s.position==='salary'?'No personal time clock or hourly schedule':'Earliest: '+(s.position==='yard_hand'?'8:00 AM':'9:00 AM')+' · 9:30–5:00 default')+'</small><button data-admin="position" data-email="'+esc(s.email)+'" '+(staffBusy?'disabled':'')+'>Save position</button></td><td><span class="pill '+(s.enabled?'ok':'warn')+'">'+(s.deletion_pending?'Deletion unfinished':s.enabled?'Active':'Suspended')+'</span><small class="staff-detail">'+esc(s.account_status)+'</small></td><td>'+(own?'Protected':'<div class="inline">'+(s.deletion_pending?'':'<button data-admin="role" data-email="'+esc(s.email)+'" '+(staffBusy?'disabled':'')+'>Save role</button><button class="'+(s.enabled?'danger':'')+'" data-admin="'+(s.enabled?'disable':'enable')+'" data-email="'+esc(s.email)+'" '+(staffBusy?'disabled':'')+'>'+(s.enabled?'Suspend access':'Restore access')+'</button>'+(['Pending email','Confirmed'].includes(s.account_status)?'<button data-admin="resend" data-email="'+esc(s.email)+'" '+(staffBusy?'disabled':'')+'>'+(s.account_status==='Pending email'?'Resend invite':'Send password reset')+'</button>':''))+'<button class="danger" data-admin="delete" data-email="'+esc(s.email)+'" '+(staffBusy?'disabled':'')+'>'+(s.deletion_pending?'Retry deletion':'Delete account')+'</button></div>')+'</td></tr>'}).join('')+'</tbody></table></div>')+'<p class="muted" style="margin-top:12px">Suspending access blocks Dales records but keeps the login. Deleting an account permanently removes its Supabase login and profile; inspection history remains. Resending email does not restore suspended access. Your own account is protected.</p></section></main>';
}
async function adminRequest(body){
 if(!identity||identity.role!=='manager'||!authSession?.access_token)throw Error('Manager access required.');
 const {data,error}=await sb.auth.getSession();if(error||!data?.session)throw Error('Sign in again.');
 const r=await fetch(cfg.url+'/functions/v1/dales-staff-admin',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,apikey:cfg.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 let result;try{result=await r.json()}catch{throw Error('Staff service unavailable.')}
 if(!r.ok||result.error)throw Error(result.error||'Staff operation failed.');
 return result;
}
async function loadStaff(){
 if(view!=='management'||identity?.role!=='manager')return;
 staffBusy=true;render();try{staffRows=await staffWithPositions()}
 catch(e){staffRows=[];staffMessage=e.message;staffNoticeKind='error'}
 finally{staffBusy=false;render()}
}
function updateAddMethod(){
 const method=$('#accountMethod')?.value,create=method==='create';
 const fields=$('#temporaryPasswordFields');if(!fields)return;
 fields.hidden=!create;$('#addPassword').required=create;$('#verifiedEmail').required=create;
 $('#inviteHelp').hidden=method!=='invite';$('#addName').disabled=method==='add_existing';
}
app.addEventListener('change',e=>{if(e.target.id==='accountMethod')updateAddMethod()});
app.addEventListener('submit',async e=>{
 const id=e.target.id;if(!['staffAddForm','profileForm','profilePasswordForm'].includes(id))return;
 e.preventDefault();if(!identity)return;
 if(id==='staffAddForm'){
   if(staffBusy||identity.role!=='manager')return;
   const position=$('#addPosition').value;if(!position||position==='unassigned')return;const action=$('#accountMethod').value,body={action,email:$('#addEmail').value.trim(),role:$('#addRole').value,name:$('#addName').value.trim()};
   if(action==='create'){body.password=$('#addPassword').value;body.confirmed=$('#verifiedEmail').checked}
   if(body.role==='manager'&&!confirm('Grant this person manager access, including the ability to manage other staff accounts?'))return;
   staffBusy=true;staffMessage='';render();
   try{await adminRequest(body);try{await staffSetPosition(body.email,position)}catch(err){throw Error('Account was created or authorized, but position setup failed. Save position in Authorized staff: '+err.message)}staffMessage=action==='invite'?'Invitation sent and staff access authorized.':'Staff access added.';staffNoticeKind='ok';staffRows=await staffWithPositions()}
   catch(err){staffMessage=err.message;staffNoticeKind='error';try{staffRows=await staffWithPositions()}catch{}}
   finally{delete body.password;staffBusy=false;render()}
   return;
 }
 if(profileBusy)return;
 profileMessage='';profileBusy=true;
 if(id==='profileForm'){
   const data={full_name:$('#profileName').value.trim(),phone:$('#profilePhone').value.trim(),job_title:$('#profileTitle').value.trim()};
   if(!data.full_name){profileMessage='Enter your full name.';profileKind='error';profileBusy=false;render();return}
   render();try{const {error}=await sb.auth.updateUser({data});if(error)throw error;identity.profile=data;identity.name=data.full_name;profileMessage='Profile updated.';profileKind='ok'}
   catch(err){profileMessage=err.message;profileKind='error'}
   finally{profileBusy=false;render()}return;
 }
 const old=$('#oldPassword').value,password=$('#changedPassword').value,repeat=$('#repeatPassword').value;
 if(password!==repeat||password.length<12||password===old){profileMessage='Use a different password of at least 12 characters, and make sure both entries match.';profileKind='error';profileBusy=false;render();return}
 render();try{const {error:reauth}=await sb.auth.signInWithPassword({email:identity.email,password:old});if(reauth)throw Error('Current password was not accepted.');
 const {error}=await sb.auth.updateUser({password});if(error)throw error;profileMessage='Password updated.';profileKind='ok'}
 catch(err){profileMessage=err.message;profileKind='error'}
 finally{profileBusy=false;render()}
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-admin]');if(!b||staffBusy||identity?.role!=='manager')return;
 if(b.dataset.admin==='refresh'){staffMessage='';return loadStaff()}
 const email=b.dataset.email,action=b.dataset.admin;if(!email)return;
 if(action==='position'){const select=[...document.querySelectorAll('[data-position-email]')].find(el=>el.dataset.positionEmail===email);if(!select)return;const position=select.value;staffBusy=true;staffMessage='';render();try{await staffSetPosition(email,position);staffRows=await staffWithPositions();staffMessage='Time-clock position saved.';staffNoticeKind='ok'}catch(err){staffMessage=err.message;staffNoticeKind='error'}finally{staffBusy=false;render()}return}
 if(email===identity.email.toLowerCase())return;
 const body={action:'set',email};
 if(action==='role'){const select=Array.from(document.querySelectorAll('[data-role-email]')).find(el=>el.dataset.roleEmail===email);if(!select)return;body.role=select.value;if(!confirm('Change '+email+' to '+({time_manager:'Time Clock Manager',manager:'Full Manager',technician:'Employee'}[body.role]||body.role)+'?'))return}
 else if(action==='disable'||action==='enable'){body.enabled=action==='enable';if(!confirm((body.enabled?'Restore':'Remove')+' portal access for '+email+'?'))return}
 else if(action==='delete'){const typed=prompt('Permanently delete the login and profile for '+email+'? Inspection history will remain. Type the employee’s email to confirm deletion.');if(typed!==email)return;body.action='delete';body.confirm_email=typed}
 else if(action==='resend'){const row=staffRows?.find(r=>r.email===email);if(!row)return;const kind=row.account_status==='Pending email'?'a new invitation':'a password reset email';if(!confirm('Send '+kind+' to '+email+'?'+(row.enabled?'':' This account will remain suspended.')))return;body.action='resend'}
 else return;
 staffBusy=true;staffMessage='';render();
 try{const result=await adminRequest(body);staffMessage=action==='delete'?'Account permanently deleted.':action==='resend'?(result.email_type==='invite'?'New invitation sent.':'Password reset sent.')+(result.enabled?'':' Access remains suspended.'):'Staff access updated.';staffNoticeKind='ok';staffRows=await staffWithPositions()}
 catch(err){staffMessage=err.message;staffNoticeKind='error';try{staffRows=await staffWithPositions()}catch{}}
 finally{staffBusy=false;render()}
});
