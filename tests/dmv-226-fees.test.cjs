const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {feeEstimate,form226Fees,dealTotals}=require('../staff/deal-calculations.js');
const base={vehicleClass:'used-passenger',fuel:'gas',mpg:25,mpgVerified:true,date:'2027-01-01',registration:'new-plates',titleOrigin:'oregon',reconstructed:false,county:'Douglas'};
test('form 226 fee breakdown matches the existing trip-free quote and excludes doc fee',()=>{
 const f=feeEstimate(base),q=form226Fees(f);
 assert.deepEqual(q.boxes,{title:10600,vin:0,late:0,registration:16200,county:0,replacement:0,transfer:0});
 assert.equal(q.total,26800);assert.equal(q.newPlates,2600);
 assert.equal(dealTotals({price:5000,docFee:50},f).dmvFees,268);
 const transfer=form226Fees(feeEstimate({...base,registration:'transfer-renew',county:'Multnomah',titleOrigin:'out-of-state',vinFee:'collect',additionalDmvFee:25,additionalDmvReason:'Late title fee',additionalDmvCategory:'late'}));
 assert.deepEqual(transfer.boxes,{title:10600,vin:900,late:2500,registration:13600,county:11200,replacement:0,transfer:3000});
 assert.equal(transfer.total,41800);
});
test('separate trip permit not remitted on form 226, unknown fees require classification',()=>{
 const fee=feeEstimate({...base,additionalDmvFee:35,additionalDmvReason:'Trip permit',additionalDmvCategory:'permit'});
 const q=form226Fees(fee);assert.equal(q.total,26800);assert.equal(q.separate,3500);assert.equal(fee.total,303);
 assert.throws(()=>form226Fees(feeEstimate({...base,additionalDmvFee:12,additionalDmvReason:'Unknown'})),/fee category/);
 assert.throws(()=>form226Fees({...fee,total:1}),/does not match/);
});
test('body code dropdown, legacy values and verified other code; manual fee categories',()=>{
 const ctx=vm.createContext({app:{addEventListener(){}},window:{addEventListener(){}},Intl,Date,esc:v=>String(v??''),DalesDealCalculations:require('../staff/deal-calculations.js')});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../staff/deal-manager.js'),'utf8'),ctx);
 const run=s=>vm.runInContext(s,ctx);
 run("dealPayload=dealDefaults({vehicle:{bodyStyle:'Sedan'}})");
 assert.equal(run("dealPayload.vehicle.bodyStyle"),'4D');
 const field=run('dealBodyStyleField()');
 assert.match(field,/<select/);for(const code of ['2D','4D','MPV','PU'])assert.match(field,new RegExp('value="'+code+'"'));
 assert.match(field,/value="4D" selected/);
 run("dealPayload.vehicle.bodyStyle='OTHER';dealPayload.vehicle.bodyStyleOther='sw'");
 assert.match(run('dealBodyStyleField()'),/vehicle.bodyStyleOther/);
 assert.equal(run('dealBodyStyleCode(dealPayload.vehicle)'),'SW');
 run("dealPayload.feeMode='manual';dealPayload.registration='transfer-renew';dealPayload.manualDmv={title:106,registration:136,plates:30,vin:9,permit:35,other:10,otherCategory:'replacement',county:60,late:25,replacement:0,reason:'Verified DMV quote'}");
 const fees=run('dealFees(dealPayload)'),q=form226Fees(fees);
 assert.deepEqual(q.boxes,{title:10600,vin:900,late:2500,registration:13600,county:6000,replacement:1000,transfer:3000});
 assert.equal(q.total,37600);assert.equal(q.separate,3500);
});
