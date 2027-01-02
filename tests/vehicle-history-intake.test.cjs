const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const H=require('../staff/vehicle-history.js');
const vin='1HGCM82633A004352',id='12345678-1234-1234-1234-123456789012',file='12345678-1234-1234-1234-123456789013.pdf';
const s=H.source('intake-1',null,vin);
const review={intakeVin:vin,intakeSource:s.key,status:'required',report:{vin,path:'intake/inspection/intake-1/'+file},titleVerified:true,reportDate:'2027-01-01',findings:'none'};
test('intake review is scoped to acquisition and VIN; imported inventory has its own key',()=>{
 assert.equal(s.key,'inspection:intake-1');assert.equal(H.source(null,id,vin).key,'inventory:'+id);
 assert.equal(H.error(s,review,'2027-01-01'),'');
 assert.match(H.error(H.source('intake-2',null,vin),review,'2027-01-01'),/not recorded/);
 assert.match(H.error(H.source('intake-1',null,'1HGCM82633A004353'),review,'2027-01-01'),/not recorded/);
 assert.match(H.error(s,{...review,report:{...review.report,path:'intake/inspection/intake-2/'+file}},'2027-01-01'),/Attach/);
 assert.match(H.error(s,{...review,reportDate:'2027-01-02'},'2027-01-01'),/date/);
 assert.match(H.error(s,{...review,findings:'disclosed'},'2027-01-01'),/findings/);
 assert.equal(H.error(s,{intakeVin:vin,intakeSource:s.key,status:'exempt',exemption:H.exceptions[0],details:'Title reviewed'},'2027-01-01'),'');
});
test('deal inherits an intact intake review and preserves original deal snapshot',async()=>{
 const app={addEventListener(){}},ctx=vm.createContext({app,console,structuredClone,Intl,Date,identity:{role:'manager',id:'manager'},canProcessDeals:()=>true,sb:{from(){return {select(){return this},eq(){return this},async maybeSingle(){return {data:{vin,payload:review}}}}}}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/vehicle-history.js'),'utf8'),ctx);
 const run=x=>vm.runInContext(x,ctx);
 ctx.row={inspection_id:'intake-1',inventory_id:id,vehicle:{vin}};ctx.deal={vehicle:{vin},date:'2027-01-01'};
 assert.equal(await run('vhLoadDeal(row,deal)'),true);assert.equal(ctx.deal.nmvtis.report.path,review.report.path);
 ctx.deal.nmvtis={report:{path:'legacy/report.pdf',vin}};
 assert.equal(await run('vhLoadDeal(row,deal)'),false);assert.equal(ctx.deal.nmvtis.report.path,'legacy/report.pdf');
});
test('sales price and fee fields disabled; ordinary deal fields stay available until account activation',()=>{
 const c=vm.createContext({app:{addEventListener(){}},window:{addEventListener(){}},identity:{role:'technician',position:'sales_staff'},canProcessDeals:()=>true,esc:v=>String(v??''),Intl,Date});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),c);
 const run=s=>vm.runInContext(s,c);run("dealPayload=dealDefaults({vehicle:{},advertised_price:5000})");
 assert.equal(run('dealAccess()'),true);
 assert.match(run("dealField('Price','price','number')"),/disabled/);
 assert.match(run("dealField('Document fee','docFee','number')"),/disabled/);
 assert.doesNotMatch(run("dealField('Purchaser','owner.name')"),/disabled/);
 run("identity.role='manager'");
 assert.doesNotMatch(run("dealField('Price','price','number')"),/disabled/);
});
