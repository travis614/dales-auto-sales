const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const app={addEventListener(){}},window={addEventListener(){}},document={addEventListener(){},hidden:false};
const memory=new Map(),sessionStorage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const ctx=vm.createContext({app,window,document,sessionStorage,Date,Intl,console,setInterval(){},identity:{id:'tech',role:'technician'},authMode:'app',authEpoch:1,sb:{functions:{}},$:()=>null,esc:x=>String(x??'').replaceAll('<','&lt;'),view:'portal'});
vm.runInContext(fs.readFileSync('staff/dashboard.js','utf8'),ctx);
const run=(s)=>vm.runInContext(s,ctx);
(async()=>{
const now=Date.parse('2026-12-30T20:00:00Z');ctx.now=now;
ctx.rows=[
{id:'today',start:'2026-12-30T20:30:00Z',details:'<unsafe>'},
{id:'tomorrow',start:'2027-01-01T01:00:00Z'},
{id:'later',start:'2027-01-01T20:00:00Z'},
{id:'cancel',start:'2026-12-30T21:00:00Z',status:'Cancelled'},
{id:'done',start:'2026-12-30T21:00:00Z',status:'Completed'},
{id:'past',start:'2026-12-30T19:00:00Z'}
];
run('appointmentAlertInit(identity.id);appointmentAlertApply(appointmentAlertState,rows,now)');
assert.equal(run('appointmentAlertState.pending.size'),2);
assert.equal(run('appointmentAlertNear(appointmentAlertState.rows,now).length'),2);
assert.match(run('appointmentAlertMarkup(now)'),/Within 1 hour/);
assert.match(run('appointmentAlertMarkup(now)'),/&lt;unsafe>/);
assert.doesNotMatch(run('appointmentAlertMarkup(now)'),/<unsafe>/);
run('appointmentAlertState.pending.clear();appointmentAlertApply(appointmentAlertState,rows,now)');
assert.equal(run('appointmentAlertState.pending.size'),0);
run("rows.push({id:'new',start:'2027-01-01T20:30:00Z'});appointmentAlertApply(appointmentAlertState,rows,now)");
assert.equal(run('appointmentAlertState.pending.size'),1);
assert.match(run('appointmentAlertMarkup(now)'),/New upcoming appointments/);
run('appointmentAlertSave(appointmentAlertState);appointmentAlertReset();appointmentAlertInit(identity.id);appointmentAlertApply(appointmentAlertState,rows,now)');
assert.equal(run('appointmentAlertState.pending.size'),1);
run("rows.find(x=>x.id==='new').status='Canceled';appointmentAlertApply(appointmentAlertState,rows,now)");
assert.equal(run('appointmentAlertState.pending.size'),0);
run('appointmentAlertReset(true);appointmentAlertInit(identity.id);appointmentAlertApply(appointmentAlertState,rows,now)');
assert.equal(run('appointmentAlertState.pending.size'),2);
run('appointmentAlertReset(true)');
ctx.calls=[];
ctx.sb.functions.invoke=async(name,{body})=>{ctx.calls.push(body);return {data:{rows:body.cursor?[{id:'b',start:new Date(Date.now()+7200000).toISOString()}]:[{id:'a',start:new Date(Date.now()+3600000).toISOString()}],nextCursor:body.cursor?null:'p2'}}};
await run('appointmentAlertLoad(true)');
assert.equal(ctx.calls.length,2);assert.equal(run('appointmentAlertState.rows.length'),2);
let prior=run('appointmentAlertState.seen.size');ctx.sb.functions.invoke=async()=>({error:true});
await run('appointmentAlertLoad(true)');assert.equal(run('appointmentAlertState.seen.size'),prior);assert.equal(run('appointmentAlertState.error'),true);
run("identity.role='unknown';appointmentAlertReset(true)");await run('appointmentAlertLoad(true)');assert.equal(run('appointmentAlertState.user'),null);
console.log('PASS: initial window, Pacific time, urgent alerts, escape, deduplication, new appointments, navigation, cancellations, logout, pagination, failure and authorization');
})().catch(e=>{console.error(e);process.exitCode=1});
