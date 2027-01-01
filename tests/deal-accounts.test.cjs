const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=n=>fs.readFileSync(path.join(__dirname,'../staff',n),'utf8');
const row={deal_id:'test-one',customer_name:'Doe, José',co_name:'Jamie Doe',phone:'(541) 555-0199',vin:'1HGCM82633A004352',plate:'ABC-123',stock:'TEST-14',year:'2002',make:'Chevrolet',model:'Tahoe',financing:'in-house',account_version:'1'};
const other={deal_id:'test-two',customer_name:'Smith, Jill',phone:'5035550110',vin:'TESTVINOTHER',vehicle_plate:'DEF 987',financing:'cash'};
const escape=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
function setup(overrides={}){
 const handlers={},result={innerHTML:''},app={innerHTML:'',addEventListener(k,v){(handlers[k]??=[]).push(v)},querySelectorAll(){return []}};
 const context=vm.createContext({app,console,Intl,Date,structuredClone,identity:{role:'manager'},view:'deals',authEpoch:1,invLoading:false,invDeals:[],header:()=>'',invNotice:()=>'',esc:escape,listingTitle:v=>[v.year,v.make,v.model].join(' '),listingPrice:v=>String(v),window:{addEventListener(){},scrollTo(){}},document:{getElementById:id=>id==='deal-account-results'?result:null},confirm:()=>true,...overrides});
 return {context,handlers,result,app,run:s=>vm.runInContext(s,context)};
}
test('directory finds punctuation-insensitive phones, reordered names, VIN, plate and stock; status filters',()=>{
 const {context,run}=setup({rows:[row,other,{...row,deal_id:'canceled',canceled_date:'2027-01-02'}]});vm.runInContext(src('deal-accounts.js'),context);
 for(const q of ['Jose Doe','DOE','Jamie','5415550199','(541) 555','004352','1hgcm82633a004352','ABC123','abc 123','test14']){
  context.query=q;assert.equal(run('accountFiltered(rows,query,"account").length'),1,q);
 }
 context.query='def-987';assert.equal(run('accountFiltered(rows,query,"other")[0].deal_id'),'test-two');
 context.query='nonexistent';assert.equal(run('accountFiltered(rows,query).length'),0);
 assert.equal(run('accountFiltered(rows,"","canceled").length'),1);
});
test('manager lookup loads only projected metadata, opens an account not in intake cache, and returns to search',async()=>{
 let selects=[],ranges=[],intakeReads=0;const dealRow={id:'test-one',vehicle:{year:'2002',make:'Chevrolet',model:'Tahoe',vin:row.vin},advertised_price:5000};
 const sb={from(table){let sel='';const q={select(s){sel=s;selects.push([table,s]);return q},order(){return q},range(a,b){ranges.push([a,b]);return Promise.resolve({data:[row,other]})},eq(){return q},async maybeSingle(){if(table==='dales_deal_intake'){intakeReads++;return {data:dealRow}}return {data:null}}};return q}};
 const {context,run,handlers,app,result}=setup({sb});
 for(const f of ['deal-calculations.js','deal-accounts.js','deal-manager.js'])vm.runInContext(src(f),context);
 run('function render(){app.innerHTML=dealsPage()} render()');assert.match(app.innerHTML,/Customer accounts/);
 const click=async(selector,ds)=>{const e={target:{closest:s=>s===selector?{dataset:ds}:null}};for(const fn of handlers.click)await fn(e)};
 await click('[data-accounts-action]',{accountsAction:'directory'});
 assert.deepEqual(ranges,[[0,199]]);assert.match(app.innerHTML,/Doe, José/);
 const projection=selects[0][1];assert.ok(projection.includes('customer_name:payload->owner->>name'));assert.ok(projection.includes('plate:payload->>presentOregonPlate'));assert.ok(!projection.split(',').includes('payload'));assert.doesNotMatch(projection,/birth|address|events|owner->>id/);
 for(const fn of handlers.input)await fn({target:{id:'deal-account-search',value:'abc123',closest:()=>null}});
 assert.match(result.innerHTML,/Doe, José/);assert.doesNotMatch(result.innerHTML,/Smith/);
 await click('[data-deal-action]',{dealAction:'open',id:'test-one'});assert.equal(intakeReads,1);assert.match(app.innerHTML,/Back to customer accounts/);
 await click('[data-deal-action]',{dealAction:'back'});assert.match(app.innerHTML,/abc123/);assert.match(app.innerHTML,/1 matching deal/);
 run('dealReset();identity={role:"technician"};render()');assert.doesNotMatch(app.innerHTML,/Doe, José|Customer accounts/);assert.equal(run('dealDirectory.rows.length'),0);
 await run('dealAccountsEnter()');assert.equal(run('dealDirectory.rows.length'),0);
});
test('in-flight directory response is discarded after session reset',async()=>{
 let resolve;const sb={from(){const q={select(){return q},order(){return q},range(){return new Promise(r=>{resolve=r})}};return q}};
 const {context,run}=setup({sb,render(){}});
 vm.runInContext(src('deal-accounts.js'),context);
 const pending=run('dealAccountsEnter()');run('authEpoch++;dealAccountsReset()');resolve({data:[row]});await pending;
 assert.equal(run('dealDirectory.rows.length'),0);assert.equal(run('dealAccountsIsOpen()'),false);
});
