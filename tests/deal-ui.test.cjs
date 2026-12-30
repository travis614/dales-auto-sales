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
