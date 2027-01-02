const accountAccess=()=>typeof dealAccess==='function'?dealAccess():identity?.role==='manager';
/* Manager-only customer lookup over the existing private deal records.
   Search metadata only; the full deal opens separately through its existing authorized flow. */
const dealAccountProjection=[
 'deal_id',
 'customer_name:payload->owner->>name',
 'co_name:payload->additionalOwners->0->>name',
 'phone:payload->owner->>phone',
 'vin:payload->vehicle->>vin',
 'plate:payload->>presentOregonPlate',
 'vehicle_plate:payload->vehicle->>plate',
 'stock:payload->vehicle->>stock',
 'year:payload->vehicle->>year',
 'make:payload->vehicle->>make',
 'model:payload->vehicle->>model',
 'financing:payload->>financing',
 'account_version:payload->bhphTestAccount->>version',
 'canceled_date:payload->trainingReversal->>date'
].join(',');
let dealDirectory={open:false,rows:[],query:'',filter:'all',loading:false,error:'',limited:false,generation:0};
function dealAccountsReset(){
 dealDirectory={open:false,rows:[],query:'',filter:'all',loading:false,error:'',limited:false,generation:dealDirectory.generation+1};
}
function dealAccountsIsOpen(){return dealDirectory.open}
const accountFold=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const accountCompact=v=>accountFold(v).replace(/[^a-z0-9]/g,'');
const accountDigits=v=>String(v??'').replace(/\D/g,'');
function accountMatches(row,query){
 const q=accountFold(query);if(!q)return true;
 const compact=accountCompact(q),tokens=q.split(/[^a-z0-9]+/).filter(Boolean);
 if(!compact)return false;
 const names=[row.customer_name,row.co_name].map(accountFold).join(' ');
 if(tokens.length&&tokens.every(t=>names.includes(t)))return true;
 if([row.vin,row.plate,row.vehicle_plate,row.stock].some(v=>accountCompact(v).includes(compact)))return true;
 const digits=accountDigits(q);
 return !!digits&&/^[\d\s()+.\-]+$/.test(q)&&accountDigits(row.phone).includes(digits);
}
function accountStatus(row){
 if(row.canceled_date)return 'canceled';
 if(row.account_version==='1'||row.account_version===1)return 'account';
 return row.financing==='in-house'?'draft':'other';
}
function accountStatusLabel(row){
 const s=accountStatus(row);
 return s==='canceled'?'Canceled deal':s==='account'?'BHPH account':s==='draft'?'Financing draft':row.financing==='outside'?'Outside financing':row.financing==='cash'?'Cash sale':'Saved deal';
}
function accountFiltered(rows,query,filter='all'){
 return rows.filter(r=>(filter==='all'||accountStatus(r)===filter)&&accountMatches(r,query))
  .sort((a,b)=>accountFold(a.customer_name).localeCompare(accountFold(b.customer_name))||String(a.deal_id).localeCompare(String(b.deal_id)));
}
function dealAccountsTabs(){
 const current=dealAccountsIsOpen();
 return '<div class="inline deal-account-tabs" role="group" aria-label="Deal Manager sections"><button class="'+(!current?'primary':'')+'" data-accounts-action="intake" aria-pressed="'+(!current)+'">Deal intake</button><button class="'+(current?'primary':'')+'" data-accounts-action="directory" aria-pressed="'+current+'">Customer accounts</button></div>';
}
function dealAccountsResults(){
 if(dealDirectory.loading)return '<p role="status">Loading customer accounts…</p>';
 if(dealDirectory.error)return '<p class="info alert" role="status">'+esc(dealDirectory.error)+'</p>';
 const matches=accountFiltered(dealDirectory.rows,dealDirectory.query,dealDirectory.filter),visible=matches.slice(0,100);
 const notice=dealDirectory.limited?'<p class="info alert">The directory reached its current 10,000-record index limit. Ask administration to expand the search before relying on incomplete results.</p>':'';
 const summary='<p class="muted" role="status">'+matches.length+' matching '+(matches.length===1?'deal':'deals')+(matches.length>visible.length?' · Showing the first '+visible.length+'; refine your search.':'')+'</p>';
 if(!visible.length)return notice+summary+'<p>No matching accounts or saved customer deals.</p>';
 return notice+summary+visible.map(r=>{
  const title=[r.year,r.make,r.model].filter(Boolean).join(' ')||'Vehicle not entered';
  const plate=r.plate||r.vehicle_plate,vin=String(r.vin||'');
  return '<article class="inventory-row"><div><h3>'+esc(r.customer_name||r.co_name||'Unnamed customer')+'</h3><p>'+esc(title)+'</p><p class="muted">'+esc([r.phone?'Phone '+r.phone:'',plate?'Plate '+plate:'',vin?'VIN …'+vin.slice(-8):'',r.stock?'Stock '+r.stock:''].filter(Boolean).join(' · ')||'No contact or vehicle identifiers entered')+'</p>'+(r.co_name&&r.co_name!==r.customer_name?'<p class="muted">Co-purchaser: '+esc(r.co_name)+'</p>':'')+'<p class="muted">'+esc(accountStatusLabel(r))+'</p></div><button class="primary" data-deal-action="open" data-id="'+esc(r.deal_id)+'">'+(accountStatus(r)==='account'?'Open account':'Open deal')+'</button></article>';
 }).join('');
}
function dealAccountsScreen(){
 const options=[['all','All saved deals'],['account','BHPH accounts'],['draft','Financing drafts'],['canceled','Canceled deals'],['other','Other saved deals']];
 return '<section class="card"><div class="inline between"><h2>Customer accounts</h2><button data-accounts-action="refresh"'+(dealDirectory.loading?' disabled':'')+'>Refresh</button></div><div class="grid two"><label class="field"><span>Search customers</span><input id="deal-account-search" type="search" autocomplete="off" maxlength="160" placeholder="Name, phone, VIN, plate or stock #" value="'+esc(dealDirectory.query)+'"></label><label class="field"><span>Show</span><select id="deal-account-filter">'+options.map(([value,label])=>'<option value="'+value+'"'+(dealDirectory.filter===value?' selected':'')+'>'+label+'</option>').join('')+'</select></label></div><div id="deal-account-results">'+dealAccountsResults()+'</div></section>';
}
function dealAccountsRefreshResults(){
 const node=document.getElementById('deal-account-results');if(node)node.innerHTML=dealAccountsResults();
}
async function dealAccountsEnter(query='',filter='all'){
 if(view!=='deals'||!accountAccess())return;
 const epoch=authEpoch,generation=dealDirectory.generation+1;
 dealDirectory={open:true,rows:[],query,filter,loading:true,error:'',limited:false,generation};render();
 const stillCurrent=()=>epoch===authEpoch&&dealDirectory.generation===generation&&dealDirectory.open&&accountAccess()&&view==='deals';
 try{
  const rows=[],batch=200,limit=10000;
  for(let i=0;i<limit;i+=batch){
   const {data,error}=await sb.from('dales_deal_details').select(dealAccountProjection).order('deal_id',{ascending:true}).range(i,i+batch-1);
   if(!stillCurrent())return;if(error)throw error;
   const page=Array.isArray(data)?data:[];rows.push(...page);
   if(page.length<batch)break;
  }
  if(!stillCurrent())return;
  dealDirectory.rows=rows;dealDirectory.limited=rows.length>=limit;
 }catch(e){if(stillCurrent()){dealDirectory.rows=[];dealDirectory.error='Unable to load customer accounts: '+(e.message||'Please retry.');}}
 finally{if(stillCurrent()){dealDirectory.loading=false;render()}}
}
app.addEventListener('input',e=>{
 if(view!=='deals'||!accountAccess()||!dealAccountsIsOpen()||dealBusy||e.target.id!=='deal-account-search')return;
 dealDirectory.query=e.target.value;dealAccountsRefreshResults();
});
app.addEventListener('change',e=>{
 if(view!=='deals'||!accountAccess()||!dealAccountsIsOpen()||dealBusy||e.target.id!=='deal-account-filter')return;
 dealDirectory.filter=e.target.value;dealAccountsRefreshResults();
});
app.addEventListener('click',async e=>{
 const b=e.target.closest('[data-accounts-action]');if(!b||view!=='deals'||!accountAccess()||dealBusy||dealCurrent)return;
 const action=b.dataset.accountsAction;
 if(action==='intake'){dealAccountsReset();render()}
 else if(action==='directory'&&!dealAccountsIsOpen())await dealAccountsEnter();
 else if(action==='refresh')await dealAccountsEnter(dealDirectory.query,dealDirectory.filter);
});
