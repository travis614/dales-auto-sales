const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('manager deal editor opens and saves private draft; non-manager sees no editor',async()=>{
 let saved=null;const events={};const app={innerHTML:'',addEventListener(k,v){events[k]=v}};
 const c=vm.createContext({app,console,Intl,Date,structuredClone,confirm:()=>true,identity:{role:'manager'},view:'deals',invLoading:false,invDeals:[{id:'fictional',vehicle:{year:'2012',make:'Lincoln',model:'MKZ',stock:'TEST',vin:'1HGCM82633A004352'},advertised_price:5000}],authEpoch:1,header:()=>'',invNotice:()=>'',listingTitle:v=>v.year+' '+v.make+' '+v.model,listingPrice:v=>'$'+v,esc:v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])),window:{addEventListener(){},scrollTo(){}},sb:{from(){const q={mode:'get',select(){return q},eq(){return q},insert(x){q.mode='insert';q.data=x;return q},update(x){q.mode='update';q.data=x;return q},async maybeSingle(){if(q.mode==='get')return {data:saved};saved={payload:q.data.payload,revision:q.data.revision||1};return {data:{revision:saved.revision}}}};return q}}});
 for(const file of ['deal-calculations.js','deal-manager.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff',file),'utf8'),c);
 vm.runInContext('function render(){app.innerHTML=dealsPage()} render()',c);assert.match(app.innerHTML,/Open deal/);
 await vm.runInContext('dealOpen("fictional")',c);assert.match(app.innerHTML,/Purchaser/);
 vm.runInContext('dealSet("owner.name","Fictional Customer");dealSet("financing","in-house");dealSet("cadence","weekly")',c);await vm.runInContext('dealSave()',c);assert.equal(saved.payload.owner.name,'Fictional Customer');
 vm.runInContext('dealReset()',c);await vm.runInContext('dealOpen("fictional")',c);assert.match(app.innerHTML,/Fictional Customer/);
 vm.runInContext('identity={role:"technician"};render()',c);assert.doesNotMatch(app.innerHTML,/data-deal-field/);
});

test('required red markers follow paperwork choices without blocking drafts',()=>{
 const mark={hidden:true,title:''},attrs={};
 const field={dataset:{dealField:'mpg'},closest(){return {querySelector(){return mark}}},setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k]}};
 const c=vm.createContext({app:{addEventListener(){},querySelectorAll(){return [field]}},window:{addEventListener(){}},Intl,Date,esc:v=>String(v??'')});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),c);
 const evaluate=s=>vm.runInContext(s,c);
 evaluate("dealPayload=dealDefaults({vehicle:{},advertised_price:5000});dealPayload.registration='new-plates';dealPayload.fuel='gas';dealPayload.mpg=20;dealPayload.titleOrigin='oregon';dealPayload.reconstructed='false'");
 assert.ok(evaluate("dealRequirement('owner.name')"));
 assert.equal(evaluate("dealRequirement('owner.email')"),'');
 assert.match(evaluate("dealField('Owner','owner.name')"),/aria-required="true"/);
 assert.match(evaluate("dealField('Email','owner.email')"),/ hidden>/);
 evaluate('dealRefreshRequired()');assert.equal(mark.hidden,false);assert.equal(attrs['aria-required'],'true');
 evaluate("dealPayload.fuel='electric';dealRefreshRequired()");assert.equal(mark.hidden,true);assert.equal(attrs['aria-required'],undefined);
 assert.ok(evaluate("dealRequirement('orego')"));
 evaluate("dealPayload.titleOrigin='out-of-state'");assert.ok(evaluate("dealRequirement('vinFee')"));
 evaluate("dealPayload.financing='in-house'");assert.ok(evaluate("dealRequirement('apr')"));assert.ok(evaluate("dealRequirement('firstDue')"));
 evaluate("dealPayload.additionalOwners[0].name='Fictional'");assert.ok(evaluate("dealRequirement('survivorship')"));
 evaluate("dealPayload.feeMode='manual'");assert.ok(evaluate("dealRequirement('manualDmv.title')"));assert.equal(evaluate("dealRequirement('vinFee')"),'');
});

test('sample printing accepts invalid VIN without changing record; normal paperwork still rejects it',async()=>{
 let options=null,download='';const c=vm.createContext({app:{addEventListener(){}},window:{addEventListener(){}},authEpoch:1,structuredClone,PDFLib:{},DalesPurchaseOrder:{async generate(...args){options=args[6];return Uint8Array.of(1)}},fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)}),URL:{createObjectURL:()=> 'blob:sample',revokeObjectURL(){}},Blob,document:{createElement(){return {click(){download=this.download}}}},setTimeout:()=>{},confirm:()=>true});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),c);
 vm.runInContext("dealPayload={owner:{name:'Fictional Sample',address:{street:'Example',city:'Roseburg',state:'OR',zip:'97471'}},vehicle:{vin:'123',year:'2010',make:'Example',model:'Test'},titleOrigin:'oregon',reconstructed:'false',registration:'title-only',docFee:50,dealerSubmits:true,financing:'cash',condition:'Runs',warranty:'AS IS - NO DEALER WARRANTY'};dealResults=()=>({fees:{items:[]},totals:{amountDue:0},payment:null})",c);
 await assert.rejects(vm.runInContext("dealDownload('po')",c),/Verify full 17-character VIN/);
 await assert.rejects(vm.runInContext("dealDownload('226')",c),/Verify full 17-character VIN/);
 await vm.runInContext("dealDownload('sample')",c);assert.equal(options.sample,true);assert.equal(download,'Dales-SAMPLE-Purchase-Order.pdf');assert.equal(vm.runInContext('dealPayload.vehicle.vin',c),'123');
});

test('automatic dealer representative follows signed-in profile for drafts and freezes when activated',()=>{
 const c=vm.createContext({app:{addEventListener(){}},window:{addEventListener(){}},identity:{role:'manager',id:'rep-one',name:'Example Manager',email:'example@example.test'},esc:v=>String(v??'')});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),c);
 const run=s=>vm.runInContext(s,c);
 run('dealPayload={salesperson:"Old draft representative"};dealApplyRepresentative(dealPayload)');
 assert.equal(run('dealPayload.salesperson'),'Example Manager');assert.equal(run('dealPayload.salespersonUserId'),'rep-one');assert.match(run('dealRepresentativeField()'),/readonly/);
 run('identity={role:"manager",id:"rep-two",name:"",email:"clerk@example.test"};dealApplyRepresentative(dealPayload)');
 assert.equal(run('dealPayload.salesperson'),'clerk@example.test');
 run('dealPayload.bhphTestAccount={version:1};identity={role:"manager",id:"rep-three",name:"Different Staff"};dealApplyRepresentative(dealPayload)');
 assert.equal(run('dealPayload.salesperson'),'clerk@example.test');assert.equal(run('dealPayload.salespersonUserId'),'rep-two');
});

test('official packet requires actual matching vehicle history report and review; sample does not attest',()=>{
 const c=vm.createContext({app:{addEventListener(){}},window:{addEventListener(){}},Intl,Date,esc:v=>String(v??'')});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),c);
 const run=s=>vm.runInContext(s,c);
 run("dealDate=()=> '2027-01-01';dealPayload=dealDefaults({vehicle:{vin:'1HGCM82633A004352'},advertised_price:5000});dealPayload.date='2027-01-01'");
 assert.ok(run("dealRequirement('nmvtis.reportDate')"));assert.ok(run("dealRequirement('nmvtis.titleVerified')"));
 assert.throws(()=>run('dealValidateNMVTIS(dealPayload)'),/Attach the actual VinAudit report/);
 run("dealPayload.nmvtis={status:'required',reportDate:'2027-01-01',report:{vin:'1HGCM82633A004352'},titleVerified:true,findings:'disclosed'}");
 assert.throws(()=>run('dealValidateNMVTIS(dealPayload)'),/Record the findings/);assert.ok(run("dealRequirement('nmvtis.details')"));
 run("dealPayload.nmvtis.details='Odometer discrepancy disclosed.'");assert.doesNotThrow(()=>run('dealValidateNMVTIS(dealPayload)'));
 run("dealPayload.vehicle.vin='1HGCM82633A004353'");assert.throws(()=>run('dealValidateNMVTIS(dealPayload)'),/Attach the actual VinAudit report/);
 run("dealPayload.nmvtis.status='exempt'");assert.ok(run("dealRequirement('nmvtis.exemption')"));assert.equal(run("dealRequirement('nmvtis.titleVerified')"),'');
});
