/* Supabase authentication and data adapter. No service-role credentials are used. */
const cfg=window.DALES_CONFIG||{};
let sb=null, authMode='loading', authError='', authPending=false, authSession=null, authEpoch=0;
let onboarding=/(?:^|[&#])type=(invite|recovery)(?:&|$)/.test(location.hash);
const authRedirect=location.origin+'/staff/';
/* Optional trusted-device session persistence. Passwords are never stored by our code. */
const rememberFlag='dales-auth-remember-v1',rememberEmailKey='dales-auth-email-v1';
function storageRead(store,key){try{return store==='local'?localStorage.getItem(key):sessionStorage.getItem(key)}catch(e){return null}}
function storageWrite(store,key,value){try{const s=store==='local'?localStorage:sessionStorage;if(value===null)s.removeItem(key);else s.setItem(key,value);return true}catch(e){return false}}
const rememberAvailable=storageWrite('local','dales-auth-storage-probe','1')&&storageWrite('local','dales-auth-storage-probe',null);
let rememberChoice=rememberAvailable&&storageRead('local',rememberFlag)==='yes',rememberMode=rememberChoice&&!onboarding,loginEmail=rememberChoice?(storageRead('local',rememberEmailKey)||''):'';
const authMemory=new Map();
const authStorage={
 getItem(key){return storageRead(rememberMode?'local':'session',key)??authMemory.get(key)??null},
 setItem(key,value){const selected=rememberMode?'local':'session';if(storageWrite(selected,key,value)){authMemory.delete(key);storageWrite(rememberMode?'session':'local',key,null)}else if(rememberMode&&storageWrite('session',key,value)){rememberMode=false;rememberChoice=false;storageWrite('local',rememberFlag,null);storageWrite('local',key,null);authMemory.delete(key)}else{authMemory.set(key,value)}},
 removeItem(key){authMemory.delete(key);storageWrite('session',key,null);storageWrite('local',key,null)}
};
function setRememberChoice(wanted){rememberChoice=rememberAvailable&&!!wanted;rememberMode=rememberChoice;storageWrite('local',rememberFlag,rememberMode?'yes':null);if(!rememberMode)storageWrite('local',rememberEmailKey,null)}

function authPanel(){
 const title=authMode==='password'?'Set your Dales password':authMode==='denied'?'Access not authorized':authMode==='unconfigured'?'Staff portal not configured':authMode==='loading'?'Connecting to staff portal':'Staff sign in';
 return '<header class="top">'+brand('Employee portal')+'<a href="/" style="color:white">Dealership website</a></header><main class="signin-shell"><section class="card signin-card"><img class="signin-logo" src="/logo.png?v=transparent-2027-1" alt="Dales Auto Sales"><h1>'+title+'</h1><p class="muted">'+(authMode==='loading'?'Checking your session…':authMode==='denied'?'Your authenticated account is not on the approved Dales staff list. Contact management.':authMode==='unconfigured'?'Contact management for setup.':'Private access for authorized Dales staff only.')+'</p>'+(authError?'<div class="info alert" role="status">'+esc(authError)+'</div>':'')+
 (authMode==='login'?'<form id="staffLogin" autocomplete="on"><label for="staffEmail">Email address</label><input id="staffEmail" name="email" type="email" autocomplete="username" value="'+esc(loginEmail)+'" required><label for="staffPassword">Password</label><input id="staffPassword" name="password" type="password" autocomplete="current-password" required><label class="remember-device" for="rememberDevice"><input id="rememberDevice" name="rememberDevice" type="checkbox" '+(rememberChoice?'checked':'')+' '+(!rememberAvailable?'disabled':'')+'><span><strong>Keep me signed in on this device</strong><small>'+(rememberAvailable?'Use on your own trusted device. Leave unchecked on a shared computer.':'This browser does not allow persistent sign-in.')+'</small></span></label><button class="primary" type="submit" '+(authPending?'disabled':'')+'>Sign in</button><button class="ghost" data-auth="reset" type="button" '+(authPending?'disabled':'')+'>Forgot password?</button></form>':authMode==='password'?'<form id="staffPasswordForm"><label for="newPassword">New password</label><input id="newPassword" type="password" minlength="12" autocomplete="new-password" required><button class="primary" type="submit">Set password</button></form>':'')+(authMode==='denied'?'<button data-auth="logout">Sign out</button>':'')+'<p class="muted" style="margin-top:12px">No public registration. Your account must be approved by management.</p></section></main>';
}
function dbError(error,status){const e=Error(error?.message||'Shared database request failed');e.status=status||503;throw e}
const stableJSON=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
async function api(path,method='GET',body){
 if(!sb||!authSession)dbError({message:'Sign in to access shared inspections.'},401);
 if(path==='/api/stock'&&method==='POST'){const {data,error}=await sb.rpc('dales_reserve_stock_number',{p_inspection_id:body.inspection_id});if(error)dbError(error);if(!/^\d+$/.test(String(data)))dbError({message:'No stock number returned'});return String(data)}
 if(path==='/api/me'){
   const {data:role,error}=await sb.rpc('dales_staff_role');
   if(error)dbError(error,401); if(!['manager','technician'].includes(role))dbError({message:'Not authorized for Dales staff records.'},401);
   const {data:accessRole,error:accessErr}=await sb.rpc('dales_access_role');if(accessErr)dbError(accessErr,401);if(!['manager','technician','time_manager'].includes(accessRole))dbError({message:'Not authorized for Dales staff records.'},401);
   const {data,error:err}=await sb.auth.getUser();if(err||!data?.user)dbError(err,401);
   const {data:positions,error:positionError}=await sb.rpc('dales_clock_positions');if(positionError)dbError(positionError,401);
   const position=(positions||[]).find(p=>p.email?.toLowerCase()===data.user.email?.toLowerCase())?.position||'unassigned';
   return {id:data.user.id,email:data.user.email,name:data.user.user_metadata?.full_name||data.user.email,profile:{full_name:data.user.user_metadata?.full_name||'',phone:data.user.user_metadata?.phone||'',job_title:data.user.user_metadata?.job_title||''},role,accessRole,position};
 }
 if(path==='/api/records'&&method==='GET'){
   let rows=[],from=0;for(;;){const {data,error}=await sb.from('dales_inspections').select('payload,revision').eq('deleted',false).order('updated_at',{ascending:false}).order('id').range(from,from+499);if(error)dbError(error);rows.push(...data);if(data.length<500)break;from+=500;}
   return {records:rows.map(row=>({record:row.payload,revision:row.revision}))};
 }
 const id=decodeURIComponent(path.split('/').pop());let query;
 if(method==='PUT'&&body.revision===0){query=sb.from('dales_inspections').insert({id,payload:body.record,revision:1}).select('revision').maybeSingle()}
 else if(method==='PUT'){query=sb.from('dales_inspections').update({payload:body.record,revision:body.revision+1}).eq('id',id).eq('revision',body.revision).eq('deleted',false).select('revision').maybeSingle()}
 else if(method==='DELETE'){query=sb.from('dales_inspections').update({deleted:true,revision:body.revision+1}).eq('id',id).eq('revision',body.revision).eq('deleted',false).select('revision').maybeSingle()}
 else dbError({message:'Invalid operation'},400);
 const {data,error}=await query;if(data&&!error)return method==='DELETE'?{deleted:true}:{revision:data.revision};
 if(error&&error.code!=='23505')dbError(error,error.code==='42501'?403:503);
 const {data:old,error:readError}=await sb.from('dales_inspections').select('payload,revision,deleted').eq('id',id).maybeSingle();
 if(readError)dbError(readError);if(method==='DELETE'&&old?.deleted)return {deleted:true};
 if(method==='PUT'&&old&&!old.deleted&&stableJSON(old.payload)===stableJSON(body.record))return {revision:old.revision};
 const e=Error('This inspection changed or was removed on another device.');e.status=409;e.data={revision:old?.revision||0,deleted:!!old?.deleted};throw e;
}
async function establishSession(session,event){
 if(!session){if(typeof policyReset==='function')policyReset();if(typeof appointmentAlertReset==='function')appointmentAlertReset(true);if(typeof portalReset==='function')portalReset();if(typeof timeReset==='function')timeReset();if(typeof taskReset==='function')taskReset();if(typeof inventoryReset==='function')inventoryReset();if(typeof photoReset==='function')photoReset();authEpoch++;authSession=null;identity=null;staffRows=null;staffMessage='';profileMessage='';loaded=false;records=[];pending={};revisions={};current=null;view=initialView;authMode='login';render();return}
 if(authSession?.user?.id===session.user.id&&authMode==='app'&&event!=='PASSWORD_RECOVERY'){authSession=session;return}
 const epoch=++authEpoch;if(typeof policyReset==='function')policyReset();if(typeof appointmentAlertReset==='function')appointmentAlertReset();if(typeof portalReset==='function')portalReset();if(typeof inventoryReset==='function')inventoryReset();if(typeof timeReset==='function')timeReset();if(typeof taskReset==='function')taskReset();authSession=session;authMode=(event==='PASSWORD_RECOVERY'||onboarding)?'password':'loading';render();
 if(authMode==='password')return;
 try{const who=await api('/api/me');if(epoch!==authEpoch)return;identity=who;if(['assign','tracking'].includes(view)&&who.role!=='manager'){view='tasks';history.replaceState(null,'','/staff/tasks/')}if(view==='timeadmin'&&!canManageTime(who)){view=canUsePersonalClock(who)?'timeclock':'portal';history.replaceState(null,'',view==='timeclock'?'/staff/timeclock/':'/staff/')}if(view==='timeclock'&&!canUsePersonalClock(who)){view=canManageTime(who)?'timeadmin':'portal';history.replaceState(null,'',view==='timeadmin'?'/staff/timeclock/management/':'/staff/')}pendingKey='dales-checkin-pending-v2-'+who.id;loadPending();authMode='app';authError='';render();taskNotificationLoad();if(typeof appointmentAlertLoad==='function'){void appointmentAlertLoad(true);if(view==='portal'&&new URLSearchParams(location.search).get('appointments')==='1'&&portalAriStaff()){void portalAriSelectScope('appointments');$('#portalAriReadSection')?.scrollIntoView({block:'start'});history.replaceState(null,'',location.pathname)}}if(view==='management')await loadStaff();else if(view==='inventory'||view==='deals')await loadInventory();else if(view==='timeclock'||view==='timeadmin')await timeLoad();else if(view==='portal')await portalLoad(true);else if(view==='policies'&&typeof policyLoad==='function')await policyLoad();else if(view!=='service')await refreshCloud()}
 catch(e){if(epoch!==authEpoch)return;identity=null;authMode='denied';authError=e.message;render()}
}
async function startAuth(){
 if(!cfg.url||!cfg.key||!window.supabase){authMode='unconfigured';authError='Authentication service unavailable.';render();return}
 try{sb=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:true,storage:authStorage,autoRefreshToken:true,detectSessionInUrl:true}});
 sb.auth.onAuthStateChange((event,session)=>{setTimeout(()=>establishSession(session,event),0)});
 }catch(e){authMode='unconfigured';authError='Authentication service could not initialize.';render()}
}
app.addEventListener('submit',async e=>{
 if(!['staffLogin','staffPasswordForm'].includes(e.target.id))return;e.preventDefault();
 if(authPending||!sb)return;authPending=true;authError='';
 try{if(e.target.id==='staffLogin'){let email=$('#staffEmail').value.trim(),password=$('#staffPassword').value;loginEmail=email;setRememberChoice($('#rememberDevice').checked);const {error}=await sb.auth.signInWithPassword({email,password});if(error)throw error;if(rememberMode)storageWrite('local',rememberEmailKey,email)}
 else{let password=$('#newPassword').value;const {error}=await sb.auth.updateUser({password});if(error)throw error; onboarding=false;await sb.auth.signOut();authMode='login';authError='Password set. Sign in with your new password.';history.replaceState(null,'',location.pathname)}
 }catch(err){authError=err.message||'Sign-in unsuccessful.';authMode=e.target.id==='staffLogin'?'login':'password'}
 finally{authPending=false;render()}
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-auth]');if(!b||!sb)return;
 if(b.dataset.auth==='logout'){if(typeof dealBusy!=='undefined'&&dealBusy){alert('Wait for the deal operation.');return}if(typeof dealDirty!=='undefined'&&dealDirty&&!confirm('Discard unsaved deal changes and sign out?'))return;if(typeof timeBusy!=='undefined'&&timeBusy){alert('Wait for the time clock operation to finish.');return}if(typeof timeEdit!=='undefined'&&timeEdit&&!confirm('Discard the unsaved time correction and sign out?'))return;if(typeof invBusy!=='undefined'&&invBusy){alert('Wait for inventory changes to finish.');return}if(typeof invDirty!=='undefined'&&invDirty&&!confirm('Discard unsaved inventory ad changes and sign out?'))return;if(typeof photoActiveOps!=='undefined'&&photoActiveOps>0){alert('Photo uploads or removals are still in progress. Wait for them to finish before signing out.');return}if(identity&&Object.keys(pending).length){await flushPending();if(Object.keys(pending).length){alert('Unsynced work remains. Export or resolve it before signing out.');return}}authError='';const {error}=await sb.auth.signOut({scope:'local'});if(error){authError='Signed out locally. The server could not confirm session revocation.';render()}}
 if(b.dataset.auth==='reset'){const email=$('#staffEmail').value.trim();loginEmail=email;if(!email){authError='Enter your authorized email address first.';render();return}const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:authRedirect});authError=error?'Password reset could not be requested. Try again or contact management.':'If this account is eligible, a password reset link will be sent.';render()}
});
render();startAuth();


