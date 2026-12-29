const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
const source = stripTypeScriptTypes(fs.readFileSync('supabase/functions/dales-ari/index.ts','utf8'));
let handler, role, configured, capabilityStatus, calls;
const env = {SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'mock-publishable'};
const json = (value,status=200) => new Response(JSON.stringify(value),{status});
const mockFetch = async (url, opt) => {
  calls.push({url,method:opt.method||'GET',headers:opt.headers});
  if(url.endsWith('/auth/v1/user')) return json({id:'mock-user'});
  if(url.endsWith('/rest/v1/rpc/dales_staff_role')) return json(role);
  if(url.endsWith('/v1/capabilities')) return capabilityStatus===200
    ? json({permissions:['vehicles.read'],actions:{'invoice.create':false},privateName:'do not display'})
    : json({error:{code:'not_allowed',message:'private error'}},capabilityStatus);
  return json({data:[{customer:'do not display',vin:'do not display'}]});
};
vm.runInNewContext(source,{Deno:{env:{get:k=>k==='ARI_API_KEY'?(configured?'mock-secret':undefined):env[k]},serve:fn=>handler=fn},fetch:mockFetch,Request,Response,AbortSignal,Date,console});
const req = (auth=true, action='status')=>new Request('https://example.supabase.co/functions/v1/dales-ari',{method:'POST',headers:{origin:'https://www.dealsatdales.com',...(auth?{authorization:'Bearer mock.jwt.token'}:{})},body:JSON.stringify({action})});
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
console.log('PASS: authentication, manager permission, missing key, read-only scope and standard probes, data redaction, rejected ARI credentials');
})().catch(e=>{console.error(e);process.exitCode=1});
