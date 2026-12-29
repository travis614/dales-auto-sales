/* Staff landing dashboard: live authorized summaries and direct vehicle lookup. */
const portalWeatherPoint='43.2191,-123.4879'; // Roseburg OR 97471 ZIP-area reference
const portalForecastLink='https://forecast.weather.gov/MapClick.php?lat=43.2191&lon=-123.4879';
let portalState;
function portalReset(){
 portalState={hours:null,value:null,weather:null,loading:false,lastLoad:0,query:'',lookup:null,searching:false,application:'',request:0,lookupRequest:0,ari:null,ariTesting:false};
}
portalReset();
function portalActive(epoch){return view==='portal'&&authMode==='app'&&identity&&authEpoch===epoch}
async function portalPaged(makeQuery){
 const out=[];
 for(let offset=0;;offset+=500){
  const {data,error}=await makeQuery().range(offset,offset+499);
  if(error)throw error;
  if(!Array.isArray(data))throw Error('Invalid data response');
  out.push(...data);if(data.length<500)return out;
 }
}
function portalWeek(today){
 const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);
}
async function portalHours(){
 const who=identity.id,manager=identity.role==='manager',today=timeLocal(Date.now()),week=portalWeek(today);
 const windowRows=(from,through,all=false)=>portalPaged(()=>{
  let query=sb.rpc('dales_time_window_v2',{p_from:from,p_through:through});
  return all?query:query.eq('employee_id',who);
 });
 const [daily,weekly,open]=await Promise.all([
  windowRows(today,today),windowRows(week,today,manager),
  sb.from('dales_time_entries').select('id,clock_in').eq('employee_id',who).eq('voided',false).is('clock_out',null).limit(1)
 ]);
 if(open.error)throw open.error;
 return {today:timeClosedSeconds(daily),week:timeClosedSeconds(weekly.filter(x=>x.employee_id===who)),team:manager?timeClosedSeconds(weekly):null,open:open.data?.[0]||null,from:week,through:today};
}
async function portalValue(){
 // Use the public snapshots rather than unpublished price edits or sold drafts.
 const rows=await portalPaged(()=>sb.from('dales_public_inventory').select('id,price').order('id'));
 return {count:rows.length,total:rows.reduce((sum,r)=>sum+Math.round(Number(r.price)*100),0)/100};
}
async function portalWeather(){
 const point=await fetchJSON('https://api.weather.gov/points/'+portalWeatherPoint);
 const endpoint=point.properties?.forecast;
 if(typeof endpoint!=='string'||!endpoint.startsWith('https://api.weather.gov/gridpoints/'))throw Error('Forecast unavailable');
 const data=await fetchJSON(endpoint),periods=data.properties?.periods;
 if(!Array.isArray(periods)||!periods.length)throw Error('Forecast unavailable');
 return {periods:periods.slice(0,10),updated:data.properties?.updated||''};
}
async function portalLoad(force=false){
 if(!identity||!sb||view!=='portal'||portalState.loading)return;
 if(!force&&Date.now()-portalState.lastLoad<120000)return;
 const epoch=authEpoch,state=portalState,request=++state.request;state.loading=true;state.lastLoad=Date.now();portalMount();
 const active=()=>portalActive(epoch)&&portalState===state&&state.request===request;
 const settle=async(key,job)=>{
  try{const result=await job();if(active())state[key]={data:result}}
  catch(e){if(active())state[key]={error:true}}
  finally{if(active())portalMount()}
 };
 await Promise.all([settle('hours',portalHours),settle('value',portalValue),settle('weather',portalWeather)]);
 if(active()){state.loading=false;portalMount()}
}
const portalNorm=x=>String(x??'').trim().toUpperCase().replace(/[\s-]/g,'');
function portalMatch(vehicle,q){
 const stock=portalNorm(vehicle?.stock),vin=portalNorm(vehicle?.vin);
 return !!q&&(stock===q||vin===q||(q.length===8&&vin.length>=8&&vin.slice(-8)===q));
}
function portalLookupResults(q,inspections,drafts){
 const byId=new Map(inspections.map(r=>[r.id,r])),bySource=new Map(drafts.map(d=>[d.inspection_id,d])),results=[];
 for(const r of inspections){
  const d=bySource.get(r.id);
  if(portalMatch(r.v,q)||(d&&portalMatch(d.vehicle,q)))results.push({r,d,vehicle:portalMatch(r.v,q)?r.v:d.vehicle});
 }
 for(const d of drafts)if(!byId.has(d.inspection_id)&&portalMatch(d.vehicle,q))results.push({r:null,d,vehicle:d.vehicle});
 return results;
}
async function portalSearch(){
 if(!identity||!sb||view!=='portal')return;
 const state=portalState,q=portalNorm(state.query);
 if(!q){state.lookup=null;state.searching=false;portalMount();return}
 const epoch=authEpoch,req=++state.lookupRequest;state.searching=true;state.lookup=null;portalMount();
 const active=()=>portalActive(epoch)&&portalState===state&&req===state.lookupRequest;
 try{
  const [result,drafts]=await Promise.all([
   api('/api/records'),
   portalPaged(()=>sb.from('dales_inventory_drafts').select('id,inspection_id,vehicle,status').order('id'))
  ]);
  if(active())state.lookup={query:state.query,results:portalLookupResults(q,result.records.map(x=>x.record),drafts)};
 }catch(e){if(active())state.lookup={error:true}}
 finally{if(active()){state.searching=false;portalMount()}}
}
function portalWeatherSymbol(s){
 if(/thunder/i.test(s))return '⛈';
 if(/snow|sleet|freezing/i.test(s))return '❄';
 if(/rain|shower|drizzle/i.test(s))return '☂';
 if(/fog|cloud|overcast/i.test(s))return '☁';
 if(/sun|clear/i.test(s))return '☀';
 return '◉';
}
function portalHoursMarkup(){
 const h=portalState.hours?.data;
 if(!h)return '<p class="muted">'+(portalState.hours?.error?'Time records unavailable. Use the time clock or refresh.':'Loading time records…')+'</p>';
 return '<div class="portal-big">'+esc(timeDuration(h.week))+'</div><p class="muted">This week · '+esc(h.from)+' to '+esc(h.through)+'</p><div class="portal-metric-row"><span>Today</span><strong>'+esc(timeDuration(h.today))+'</strong></div><div class="portal-metric-row"><span>Clock status</span><strong class="'+(h.open?'portal-good':'')+'">'+(h.open?'Clocked in':'Clocked out')+'</strong></div>'+(h.team!==null?'<div class="portal-metric-row"><span>All staff this week</span><strong>'+esc(timeDuration(h.team))+'</strong></div>':'')+'<small>Closed, paid hours after recorded unpaid meals; open shifts are not included.</small>';
}
function portalValueMarkup(){
 const d=portalState.value?.data;
 if(!d)return '<p class="muted">'+(portalState.value?.error?'Advertised value unavailable. Refresh to retry.':'Loading published inventory…')+'</p>';
 return '<div class="portal-big">'+esc(listingPrice(d.total))+'</div><p class="muted">'+d.count+' published vehicle'+(d.count===1?'':'s')+'</p><p class="portal-value-caption">Total current asking prices. Excludes sold vehicles, private drafts and unpublished price changes.</p>';
}
function portalWeatherMarkup(){
 const w=portalState.weather?.data;
 if(!w)return '<p class="muted">'+(portalState.weather?.error?'Forecast unavailable right now. Open the NWS forecast or refresh to retry.':'Loading local forecast…')+'</p>';
 const periods=w.periods,daytime=periods.filter(x=>x.isDaytime).slice(0,5);
 const show=periods[0].isDaytime?daytime:[periods[0],...daytime.slice(0,4)];
 return '<div class="portal-forecast">'+show.map(p=>{
  const next=periods[periods.indexOf(p)+1],low=p.isDaytime&&next&&!next.isDaytime?next.temperature:null,rain=p.probabilityOfPrecipitation?.value;
  return '<div class="portal-weather-day"><strong>'+esc(p.name)+'</strong><span class="portal-weather-symbol" aria-hidden="true">'+portalWeatherSymbol(p.shortForecast)+'</span><div class="portal-temp">'+esc(p.temperature)+'°'+esc(p.temperatureUnit||'F')+(low!==null?'<small> / '+esc(low)+'°</small>':'')+'</div><span>'+esc(p.shortForecast)+'</span>'+(Number.isFinite(rain)?'<small>'+rain+'% precipitation</small>':'')+'</div>';
 }).join('')+'</div>'+(w.updated?'<small>Forecast updated '+esc(new Date(w.updated).toLocaleString('en-US',{timeZone:'America/Los_Angeles',dateStyle:'short',timeStyle:'short'}))+' Pacific · National Weather Service</small>':'<small>National Weather Service</small>');
}
function portalLookupMarkup(){
 const state=portalState;
 if(state.searching)return '<p class="muted" role="status">Searching shared records…</p>';
 if(!state.lookup)return '';
 if(state.lookup.error)return '<p class="info alert" role="alert">Could not complete lookup. Try again when the shared database is available.</p>';
 const results=state.lookup.results;
 if(!results.length)return '<p class="muted" role="status">No vehicle found for '+esc(state.lookup.query)+'. Check the stock number or VIN and try again.</p>';
 return '<p class="muted" role="status">'+results.length+' matching vehicle'+(results.length===1?'':'s')+'</p>'+results.map(({r,d,vehicle:v})=>'<div class="portal-lookup-result"><div><h3>'+esc(listingTitle(v))+'</h3><p>Stock '+esc(v.stock||'—')+' · VIN '+esc(v.vin||'—')+'</p><small>'+esc(r?.status||'Imported inventory')+(d?' · '+esc(invStatus(d)):'')+'</small></div><div class="inline">'+(r?'<a class="task-open-link" href="/staff/checkin/?record='+encodeURIComponent(r.id)+'">Inspection</a>':'')+(d?'<a class="task-open-link" href="/staff/inventory/?ad='+encodeURIComponent(d.id)+'">'+(d.status==='sold'?'Sold ad record':'Open ad')+'</a>':r?'<a class="task-open-link" href="/staff/inventory/?inspection='+encodeURIComponent(r.id)+'">Prepare ad</a>':'')+'</div></div>').join('');
}
function portalAriMarkup(){
 const state=portalState, result=state.ari;
 if(state.ariTesting)return '<p class="muted" role="status">Testing the secure ARI connection…</p>';
 if(!result)return '<p class="muted">Check the server-side API credential and available permissions.</p>';
 if(result.error)return '<p class="info alert" role="alert">'+esc(result.error)+'</p>';
 if(!result.configured)return '<p class="info alert">ARI_API_KEY is not configured in Supabase Edge Function secrets.</p>';
 const labels={capabilities:'Scoped capabilities',vehicles:'Vehicle records',invoices:'Invoices',estimates:'Estimates',jobCards:'Job cards',appointments:'Appointments'};
 const results=result.results||{},cap=results.capabilities?.capabilities,permissions=Array.isArray(cap?.permissions)?cap.permissions:[],actions=cap?.actions||{};
 const details=Object.entries(results).map(([key,value])=>'<div class="portal-metric-row"><span>'+esc(labels[key]||key)+'</span><strong class="'+(value?.ok?'portal-good':'')+'">'+(value?.ok?'Available':esc(value?.status?'HTTP '+value.status+(value.code?' — '+value.code:''):'Connection unavailable'))+'</strong></div>').join('');
 return '<p class="'+(result.connected?'info':'info alert')+'" role="status">'+(result.connected?'Connected to ARI.':'ARI connection not verified.')+' '+(result.keyMode==='scoped'?'Scoped capability endpoint available.':result.keyMode==='standard-read'?'Standard read API available; write access not verified.':'Check the API key and ARI account permissions.')+'</p>'+details+(permissions.length?'<p><strong>Reported permissions</strong><br>'+esc(permissions.join(', '))+'</p>':'')+(Object.keys(actions).length?'<p><strong>Reported actions</strong></p>'+Object.entries(actions).map(([name,value])=>'<div class="portal-metric-row"><span>'+esc(name)+'</span><strong>'+esc(value===true?'Enabled':value===false?'Disabled':'Reported')+'</strong></div>').join(''):'')+'<p class="muted">No customer records were displayed or changed.</p><p class="muted">Checked '+esc(new Date(result.checkedAt).toLocaleString())+'</p>';
}
async function portalTestAri(){
 if(view!=='portal'||authMode!=='app'||identity?.role!=='manager'||portalState.ariTesting)return;
 const state=portalState,epoch=authEpoch;state.ariTesting=true;state.ari=null;portalMount();
 try{
  const {data,error}=await sb.functions.invoke('dales-ari',{body:{action:'status'}});
  if(error)throw error;
  if(!data||typeof data.configured!=='boolean')throw Error('Invalid connection response');
  if(portalActive(epoch)&&state===portalState)state.ari=data;
 }catch(err){if(portalActive(epoch)&&state===portalState)state.ari={error:'Connection test could not be completed. Confirm your manager sign-in, then try again.'}}
 finally{state.ariTesting=false;if(portalActive(epoch)&&state===portalState)portalMount()}
}
function portalDashboardMarkup(modules){
 return '<main class="portal-main portal-dashboard"><div class="portal-heading"><div><h1>Employee dashboard</h1><p class="muted">Welcome, '+esc(identity?.name||identity?.email||'Dales staff')+'.</p></div><form id="portalAppForm" class="portal-app-select"><label for="portalAppSelect">Applications</label><div class="inline"><select id="portalAppSelect" required><option value="">Select application</option>'+modules.map(m=>'<option value="'+esc(m.href)+'" '+(portalState.application===m.href?'selected':'')+'>'+esc(m.name)+'</option>').join('')+'</select><button class="primary" type="submit">Open</button></div></form></div><section class="card portal-lookup"><h2>Vehicle lookup</h2><form id="portalSearchForm" class="portal-search"><label class="sr-only" for="portalQuery">Stock number or VIN</label><input id="portalQuery" value="'+esc(portalState.query)+'" placeholder="Stock number, VIN, or last 8 of VIN" autocomplete="off" autocapitalize="characters" required><button class="primary" type="submit" '+(portalState.searching?'disabled':'')+'>Search</button></form><div id="portalLookup">'+portalLookupMarkup()+'</div></section><div class="portal-summary-head"><h2>At a glance</h2><button class="ghost" data-portal-refresh '+(portalState.loading?'disabled':'')+'>'+(portalState.loading?'Refreshing…':'Refresh dashboard')+'</button></div><div class="portal-summary-grid"><section class="card portal-metric"><div class="inline between"><h2>My worked hours</h2><a href="/staff/timeclock/">Time clock</a></div><div id="portalHours">'+portalHoursMarkup()+'</div></section><section class="card portal-metric"><div class="inline between"><h2>Advertised inventory value</h2><a href="/staff/inventory/">Inventory</a></div><div id="portalValue">'+portalValueMarkup()+'</div></section></div><section class="card portal-weather"><div class="inline between"><div><h2>Weather forecast</h2><p class="muted">Roseburg, OR 97471</p></div><a href="'+esc(portalForecastLink)+'" target="_blank" rel="noopener">Full forecast</a></div><div id="portalWeather">'+portalWeatherMarkup()+'</div></section>'+(identity?.role==='manager'?'<section class="card portal-metric"><div class="inline between"><h2>ARI repair system</h2><button class="primary" data-ari-test '+(portalState.ariTesting?'disabled':'')+'>'+(portalState.ariTesting?'Testing…':'Test ARI connection')+'</button></div><div id="portalAri" aria-live="polite">'+portalAriMarkup()+'</div></section>':'')+'</main>';
}
function portalMount(){
 if(view!=='portal')return;
 for(const [id,markup] of [['portalHours',portalHoursMarkup],['portalValue',portalValueMarkup],['portalWeather',portalWeatherMarkup],['portalLookup',portalLookupMarkup],['portalAri',portalAriMarkup]]){
  const el=$('#'+id);if(el)el.innerHTML=markup();
 }
 const refresh=$('[data-portal-refresh]');if(refresh){refresh.disabled=portalState.loading;refresh.textContent=portalState.loading?'Refreshing…':'Refresh dashboard'}
 const submit=$('#portalSearchForm button');if(submit)submit.disabled=portalState.searching;
 const ari=$('[data-ari-test]');if(ari){ari.disabled=portalState.ariTesting;ari.textContent=portalState.ariTesting?'Testing…':'Test ARI connection'}
}
app.addEventListener('input',e=>{if(view==='portal'&&e.target.id==='portalQuery'){portalState.query=e.target.value;portalState.lookup=null;portalState.lookupRequest++;portalState.searching=false;const result=$('#portalLookup');if(result)result.innerHTML='';const submit=$('#portalSearchForm button');if(submit)submit.disabled=false}});
app.addEventListener('change',e=>{if(view==='portal'&&e.target.id==='portalAppSelect')portalState.application=e.target.value});
app.addEventListener('submit',e=>{
 if(view!=='portal'||!identity)return;
 if(e.target.id==='portalSearchForm'){e.preventDefault();void portalSearch()}
 if(e.target.id==='portalAppForm'){e.preventDefault();const path=$('#portalAppSelect')?.value;if(path&&/^\/staff\/[a-z/]+\/$/.test(path))location.assign(path)}
});
app.addEventListener('click',e=>{if(view==='portal'&&e.target.closest('[data-portal-refresh]'))void portalLoad(true);if(view==='portal'&&e.target.closest('[data-ari-test]'))void portalTestAri()});
window.addEventListener('focus',()=>{if(view==='portal')void portalLoad()});
window.addEventListener('online',()=>{if(view==='portal')void portalLoad(true)});
setInterval(()=>{if(view==='portal'&&!document.hidden)void portalLoad()},300000);
