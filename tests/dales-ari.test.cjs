const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
const source = stripTypeScriptTypes(fs.readFileSync('supabase/functions/dales-ari/index.ts','utf8'));
let handler, role, configured, capabilityStatus, calls, fixtureMode;
const env = {SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'mock-publishable'};
const json = (value,status=200) => new Response(JSON.stringify(value),{status});
const mockFetch = async (url, opt) => {
  calls.push({url,method:opt.method||'GET',headers:opt.headers});
  if(url.endsWith('/auth/v1/user')) return json({id:'mock-user'});
  if(url.endsWith('/rest/v1/rpc/dales_staff_role')) return json(role);
  if(url.endsWith('/v1/capabilities')) return capabilityStatus===200
    ? json({permissions:['vehicles.read'],actions:{'invoice.create':false},privateName:'do not display'})
    : json({error:{code:'not_allowed',message:'private error'}},capabilityStatus);
  if(fixtureMode){
    const u=new URL(url), vehicle={id:'vehicle1',year:2020,make:'Honda',model:'Civic',vin:'JHLRE48508C123456',mileage:123456,phone:'private phone',secret:'mock-secret'};
    const doc={id:'document1',number:1043,type:'JobCard',formType:'Estimate',status:'In progress',customer:{id:'recon1',name:'Recon Presale',phone:'private phone'},vehicle:{id:vehicle.id,description:'2020 Honda Civic',vin:vehicle.vin},totals:{total:123.45,parts:23.45,labor:100},dates:{ordered:'2026-12-29T18:00:00Z'},private:'do not display'};
    if(u.pathname==='/v1/vehicles')return json({data:[vehicle,{...vehicle,id:'vehicle2',vin:'JHLRE48508C111111'}],total:1,nextCursor:null});
    if(u.pathname==='/v1/customers')return json({data:[{id:'recon1',name:'Recon Presale',email:'private email'}],total:1,nextCursor:null});
    if(u.pathname==='/v1/job-cards')return json({data:[doc,{...doc,id:'document2',status:'Completed',customer:{id:'other',name:'Other customer'},vehicle:{id:'other',vin:'OTHER'}}],total:1,nextCursor:'safe-cursor'});
    if(u.pathname==='/v1/appointments')return json({data:[{id:'a1',customerName:'Recon Presale',customerId:'recon1',vehicleId:vehicle.id,vehicleDescription:'2020 Honda Civic',startDate:new Date(Date.now()+3600000).toISOString(),details:'Service',phone:'private phone'}],total:1,nextCursor:null});
    if(u.pathname==='/v1/job-cards/document1')return json({data:doc});
    if(u.pathname==='/v1/job-cards/document2')return json({data:{...doc,id:'document2',status:'Completed',customer:{id:'other',name:'Other customer'}}});
    if(u.pathname==='/v1/job-cards/document1/items')return json({data:{parts:[{description:'Brake pads',quantity:1,amount:23.45,partNumber:'123',cost:1,private:'do not display'}],labor:[{name:'Brake service',hours:1,rate:100,amount:100}],truncated:false}});
  }
  return json({data:[{customer:'do not display',vin:'do not display'}]});
};
vm.runInNewContext(source,{Deno:{env:{get:k=>k==='ARI_API_KEY'?(configured?'mock-secret':undefined):env[k]},serve:fn=>handler=fn},fetch:mockFetch,Request,Response,AbortSignal,Date,URL,console});
const req = (auth=true, action='status')=>new Request('https://example.supabase.co/functions/v1/dales-ari',{method:'POST',headers:{origin:'https://www.dealsatdales.com',...(auth?{authorization:'Bearer mock.jwt.token'}:{})},body:JSON.stringify(typeof action==="string"?{action}:action)});
(async()=>{
configured=true; capabilityStatus=200; role='manager'; calls=[];
let r=await handler(req(false));assert.equal(r.status,401);assert.equal(calls.length,0);
role='technician';r=await handler(req());assert.equal(r.status,403);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
role='manager';configured=false;calls=[];r=await handler(req());assert.equal((await r.json()).configured,false);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
configured=true;calls=[];r=await handler(req(true,'write'));assert.equal(r.status,400);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
calls=[];r=await handler(req());let body=await r.json();assert.equal(body.connected,true);assert.equal(body.keyMode,'scoped');assert.deepEqual(body.results.capabilities.capabilities.permissions,['vehicles.read']);assert.equal(body.results.capabilities.capabilities.actions['invoice.create'],false);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,1);
assert.doesNotMatch(JSON.stringify(body),/mock-secret|do not display/);
capabilityStatus=403;calls=[];r=await handler(req());body=await r.json();assert.equal(body.keyMode,'standard-read');assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,6);assert.ok(calls.filter(x=>x.url.includes('api.ari.app')).every(x=>x.method==='GET'));assert.doesNotMatch(JSON.stringify(body),/mock-secret|do not display|private error/);
capabilityStatus=401;calls=[];r=await handler(req());body=await r.json();assert.equal(body.connected,false);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,1);
fixtureMode=true;calls=[];r=await handler(req(true,{action:'vehicles',vin:'JHLRE48508C123456'}));body=await r.json();assert.equal(body.rows.length,1);assert.equal(body.rows[0].id,'vehicle1');assert.doesNotMatch(JSON.stringify(body),/private phone|mock-secret/);
assert.match(calls.at(-1).url,/vin=JHLRE48508C123456/);
calls=[];r=await handler(req(true,{action:'list',scope:'vehicle',resource:'job-cards',vehicleId:'vehicle1'}));body=await r.json();assert.equal(body.rows.length,1);assert.equal(body.rows[0].number,'1043');assert.equal(body.nextCursor,'safe-cursor');assert.doesNotMatch(JSON.stringify(body),/private phone|do not display|Other customer/);assert.match(calls.at(-1).url,/vehicleId=vehicle1/);
calls=[];r=await handler(req(true,{action:'list',scope:'recon',resource:'job-cards'}));body=await r.json();assert.equal(body.rows[0].customer,'Recon Presale');assert.equal(body.rows.length,1);assert.match(calls.at(-2).url,/name=Recon\+Presale/);assert.match(calls.at(-1).url,/customerId=recon1/);assert.match(calls.at(-1).url,/archived=false/);
calls=[];r=await handler(req(true,{action:'list',scope:'shop',resource:'appointments'}));body=await r.json();assert.equal(body.rows[0].details,'Service');assert.doesNotMatch(JSON.stringify(body),/private phone/);assert.match(calls.at(-1).url,/startDateFrom=/);assert.match(calls.at(-1).url,/startDateTo=/);
calls=[];r=await handler(req(true,{action:'items',resource:'job-cards',id:'document1'}));body=await r.json();assert.equal(body.rows.length,2);assert.equal(body.rows[0].description,'Brake pads');assert.equal(body.rows[1].name,'Brake service');assert.doesNotMatch(JSON.stringify(body),/do not display|"cost"/);assert.ok(calls.filter(x=>x.url.includes('api.ari.app')).every(x=>x.method==='GET'));
for(const bad of [{action:'items',resource:'job-cards',id:'../../customers'},{action:'list',resource:'customers',scope:'shop'},{action:'vehicles',vin:'<script>'},{action:'list',resource:'job-cards',scope:'vehicle',vehicleId:'../'}]){
 calls=[];r=await handler(req(true,bad));body=await r.json();assert.equal(body.error,true);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
}
role='technician';calls=[];r=await handler(req(true,{action:'list',resource:'job-cards',scope:'shop'}));assert.equal(r.status,200);body=await r.json();assert.equal(body.rows.length,1);assert.equal(body.rows[0].id,'document1');assert.equal(body.total,null);
calls=[];r=await handler(req(true,{action:'list',resource:'job-cards',scope:'recon'}));body=await r.json();assert.equal(body.rows.length,1);assert.equal(body.rows[0].customer,'Recon Presale');
calls=[];r=await handler(req(true,{action:'list',resource:'appointments',scope:'shop'}));body=await r.json();assert.equal(body.rows.length,1);assert.equal(body.rows[0].details,'Service');
calls=[];r=await handler(req(true,{action:'items',resource:'job-cards',id:'document1'}));body=await r.json();assert.equal(body.rows.length,2);assert.ok(calls.at(-2).url.endsWith('/job-cards/document1'));assert.ok(calls.at(-1).url.endsWith('/job-cards/document1/items'));
calls=[];r=await handler(req(true,{action:'items',resource:'job-cards',id:'document2'}));body=await r.json();assert.equal(body.error,true);assert.equal(body.status,403);assert.equal(calls.filter(x=>x.url.includes('/items')).length,0);
for(const protectedAction of [{action:'status'},{action:'vehicles',vin:'JHLRE48508C123456'},{action:'list',scope:'vehicle',resource:'job-cards',vehicleId:'vehicle1'},{action:'list',scope:'shop',resource:'invoices'},{action:'list',scope:'shop',resource:'estimates'},{action:'items',resource:'invoices',id:'document1'}]){
 calls=[];r=await handler(req(true,protectedAction));assert.equal(r.status,403);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
}
role=null;calls=[];r=await handler(req(true,{action:'list',resource:'job-cards',scope:'shop'}));assert.equal(r.status,403);assert.equal(calls.filter(x=>x.url.includes('api.ari.app')).length,0);
console.log('PASS: authentication, staff operational and manager historical permissions, missing key, read-only scope and standard probes, data redaction, rejected ARI credentials, VIN history, Recon Presale filtering, appointments, line items, and GET-only access');
})().catch(e=>{console.error(e);process.exitCode=1});
