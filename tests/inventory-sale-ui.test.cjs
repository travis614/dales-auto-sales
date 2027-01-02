const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../staff/inventory.js'),'utf8');
function harness(role='manager'){
 const h={rpc:[],nav:[],inserts:[],renders:[],confirm:true,dealOpens:[],history:[],handlers:{}};
 const c=vm.createContext({app:{addEventListener(k,v){h.handlers[k]=v}},identity:{role},view:'inventory',authEpoch:1,structuredClone,URLSearchParams,location:{pathname:'/staff/inventory/',search:'',assign(v){h.nav.push(v)}},history:{replaceState(...x){h.history.push(x)}},window:{scrollTo(){}},esc:v=>String(v??'').replace(/[&<>"']/g,'!'),listingTitle:v=>[v.year,v.make,v.model].filter(Boolean).join(' '),listingMileage:v=>v==null?'':String(v),listingPrice:v=>v==null?'Call for price':'$'+v,listingUrl:id=>'/inventory/'+id,listingKeys:['year','make','model','stock','vin','mileage'],header:()=>'',confirm:()=>h.confirm,render(){},sb:{async rpc(name,args){h.rpc.push({name,args});return h.rpcError?{error:{message:'Listing changed'}}:{}},from(name){let q={table:name,insert(payload){h.inserts.push(structuredClone(payload));q.payload=payload;return q},select(){return q},eq(){return q},single:async()=>({data:{...q.payload,id:'new-stock',revision:1,status:'draft'}}),maybeSingle:async()=>({data:{id:'deal-001'}})};return q}}});
 vm.runInContext(source,c);
 const run=s=>vm.runInContext(s,c);
 run("invRecords=[{id:'inspection-a',v:{year:'2012',make:'Ford',model:'Focus',stock:'101',mileage:130000},status:'Completed',final:{decision:'Approved for retail sale'}},{id:'inspection-b',v:{year:'2015',make:'Toyota',model:'Camry',stock:'102'},status:'Started'},{id:'inspection-sold',v:{year:'2010',make:'Jeep',model:'Liberty',stock:'103'}}];invDrafts=[{id:'saved',inspection_id:'inspection-a',vehicle:{year:'2012',make:'Ford',model:'Focus',stock:'101'},revision:4,status:'published',photos:[],price:6000},{id:'imported',inspection_id:null,legacy_source_id:'fb-id',vehicle:{year:'2011',make:'Honda',model:'Civic',stock:'FB1'},revision:2,status:'published',photos:[],price:5000},{id:'sold',inspection_id:'inspection-sold',vehicle:{year:'2010',make:'Jeep',model:'Liberty'},status:'sold',photos:[],price:2000}]");
 return {h,c,run};
}
test('unified inventory includes imported, saved, and unsaved check-ins once; sold excluded from available',()=>{
 const {run}=harness();const html=run('inventoryPage()');
 assert.equal(run('invAvailableRows().length'),3);assert.equal((html.match(/Sell Vehicle/g)||[]).length,3);assert.match(html,/Available inventory/);assert.match(html,/2011 Honda Civic/);assert.doesNotMatch(html,/Imported Facebook inventory/);assert.equal((html.match(/2012 Ford Focus/g)||[]).length,1);
});
test('manager sells imported stock through existing atomic action with its revision and opens deal',async()=>{
 const {run,h}=harness();await run("invSell(null,invDrafts.find(d=>d.id==='imported'))");assert.deepEqual(structuredClone(h.rpc[0]),{name:'dales_inventory_action',args:{p_id:'imported',p_action:'sold',p_revision:2}});assert.equal(h.inserts.length,0);assert.equal(h.nav[0],'/staff/deals/?deal=deal-001');assert.equal(run("invDrafts.find(d=>d.id==='imported').status"),'sold');
});
test('unsaved check-in can sell without creating a public listing or fabricated inspection',async()=>{
 const {run,h}=harness();await run("invSell(invSource('inspection-b'),null)");assert.equal(h.inserts[0].inspection_id,'inspection-b');assert.equal(h.inserts[0].price,null);assert.equal(h.rpc[0].args.p_id,'new-stock');assert.equal(h.nav[0],'/staff/deals/?deal=deal-001');
});
test('cancel or non-manager access never calls sale RPC',async()=>{
 let {run,h}=harness();h.confirm=false;await run("invSell(null,invDrafts.find(d=>d.id==='imported'))");assert.equal(h.rpc.length,0);assert.equal(h.nav.length,0);
 ({run,h}=harness('technician'));assert.doesNotMatch(run('inventoryPage()'),/Sell Vehicle/);await run("invSell(null,invDrafts.find(d=>d.id==='imported'))");assert.equal(h.rpc.length,0);
});
test('stale revision failure leaves vehicle in inventory',async()=>{
 const {run,h}=harness();h.rpcError=true;await run("invSell(null,invDrafts.find(d=>d.id==='imported'))");assert.equal(h.nav.length,0);assert.equal(run("invDrafts.find(d=>d.id==='imported').status"),'published');assert.equal(run('invError'),true);
});

test('direct deal link opens only matching existing intake for manager',async()=>{
 const {run,c,h}=harness();c.api=async()=>({records:[]});c.portalPaged=async()=>[];c.dealOpen=async id=>h.dealOpens.push(id);c.sb.from=()=>({select(){return this},order:async()=>({data:[{id:'deal-001',inventory_id:'imported'}]})});c.location.pathname='/staff/deals/';c.location.search='?deal=deal-001';run("view='deals'");await run('loadInventory()');assert.deepEqual(h.dealOpens,['deal-001']);assert.equal(h.history[0][2],'/staff/deals/');await run('loadInventory()');assert.equal(h.dealOpens.length,1);
});
