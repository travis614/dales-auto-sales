// Authorized staff read-only ARI access; historical records remain manager-only.
// ARI_API_KEY stays in the Supabase runtime; only explicitly selected fields are returned.
const origins = new Set(["https://dealsatdales.com", "https://www.dealsatdales.com"]);
const safeCode = (x: unknown): string =>
  typeof x === "string" && /^[a-z_]{1,75}$/.test(x) ? x : "unknown";
const allowedName = (x: unknown): x is string =>
  typeof x === "string" && /^[a-zA-Z][a-zA-Z0-9_.:-]{0,99}$/.test(x);
const timeout = () => AbortSignal.timeout(8500);

async function authorize(req: Request): Promise<number | "manager" | "technician"> {
  const token = req.headers.get("authorization");
  if (!token || !/^Bearer [\w.-]+$/i.test(token)) return 401;
  const base = Deno.env.get("SUPABASE_URL");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (() => { try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default; } catch { return ""; } })();
  if (!base || !apiKey) return 503;
  const headers = { authorization: token, apikey: apiKey, "content-type": "application/json" };
  try {
    const user = await fetch(base + "/auth/v1/user", { headers, signal: timeout(), redirect: "error" });
    if (!user.ok) return user.status === 401 || user.status === 403 ? 401 : 503;
    if (typeof (await user.json())?.id !== "string") return 401;
    const role = await fetch(base + "/rest/v1/rpc/dales_staff_role", {
      method: "POST", headers, body: "{}", signal: timeout(), redirect: "error"
    });
    if (!role.ok) return role.status === 401 || role.status === 403 ? 403 : 503;
    const staffRole=await role.json();
    return staffRole==="manager"||staffRole==="technician"?staffRole:403;
  } catch { return 503; }
}

function capabilities(body: any) {
  const data = body?.data && !Array.isArray(body.data) ? body.data : body;
  const names: string[] = [];
  const actionFlags: Record<string, boolean | null> = {};
  for (const key of ["permissions", "scopes"]) {
    const value = data?.[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        if (allowedName(item)) names.push(item);
        else if (allowedName(item?.name) && (item.enabled === true || item.granted === true)) names.push(item.name);
      }
    } else if (value && typeof value === "object") {
      for (const [name, enabled] of Object.entries(value)) {
        if (allowedName(name) && (enabled === true || (enabled as any)?.enabled === true || (enabled as any)?.granted === true)) names.push(name);
      }
    }
  }
  const actions = data?.actions;
  if (Array.isArray(actions)) {
    for (const action of actions) {
      if (allowedName(action)) actionFlags[action] = null;
      else if (allowedName(action?.name)) actionFlags[action.name] = typeof action.enabled === "boolean" ? action.enabled : null;
    }
  } else if (actions && typeof actions === "object") {
    for (const [name, value] of Object.entries(actions)) {
      if (allowedName(name)) actionFlags[name] = typeof value === "boolean" ? value : typeof (value as any)?.enabled === "boolean" ? (value as any).enabled : null;
    }
  }
  return { permissions: [...new Set(names)].sort().slice(0, 200), actions: actionFlags,
    timeZone: typeof data?.timeZone === "string" && /^[A-Za-z_+\-/]{1,80}$/.test(data.timeZone) ? data.timeZone : null };
}

async function probe(key: string, path: string) {
  try {
    const r = await fetch("https://api.ari.app" + path, {
      headers: { authorization: "Bearer " + key, accept: "application/json" },
      signal: timeout(), redirect: "error"
    });
    const body = await r.json().catch(() => null);
    const result: Record<string, unknown> = { ok: r.ok && body !== null, status: r.status };
    if (!r.ok) result.code = safeCode(body?.error?.code);
    else if (body === null) result.code = "invalid_response";
    else if (path === "/v1/capabilities") result.capabilities = capabilities(body);
    // No sample record fields are returned.
    return result;
  } catch { return { ok: false, status: 0, code: "transport_error" }; }
}


// Allow-list the operations and fields. No URL, method, arbitrary filters, or credentials
// supplied by the client are used for upstream requests.
const plain = (v: unknown, max = 240) => typeof v === "string" ? v.slice(0,max) : null;
const scalar = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
const flag = (v: unknown) => typeof v === "boolean" ? v : null;
const idOK = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const recordNumber = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? String(v) : plain(v,60);
const resources = new Set(["job-cards","estimates","invoices","appointments"]);
function vehicleRow(v: any) {
  return {id: plain(v.id,128), year: scalar(v.year) ?? plain(v.year,10), make: plain(v.make), model: plain(v.model),
    vin: plain(v.vin,32), unitNumber: plain(v.unitNumber,50), mileage: scalar(v.mileage), mileageUnit: plain(v.mileageUnit,20)};
}
function documentRow(v: any) {
  return {id: plain(v.id,128), number: recordNumber(v.number), type: plain(v.type,50), formType: plain(v.formType,50),
    status: plain(v.status,120), archived: flag(v.archived), paid: flag(v.paid),
    customer: plain(v.customer?.name), vehicle: plain(v.vehicle?.description),
    vin: plain(v.vehicle?.vin,32), vehicleId: plain(v.vehicle?.id,128), customerId: plain(v.customer?.id,128),
    ordered: plain(v.dates?.ordered,40), promised: plain(v.dates?.promised,40),
    mileageIn: scalar(v.mileage?.in), mileageUnit: plain(v.mileage?.unit,20),
    parts: scalar(v.totals?.parts), labor: scalar(v.totals?.labor), total: scalar(v.totals?.total),
    balanceDue: scalar(v.totals?.balanceDue), updatedAt: plain(v.updatedAt,40)};
}
function appointmentRow(v: any) {
  return {id: plain(v.id,128), customer: plain(v.customerName), vehicle: plain(v.vehicleDescription),
    vehicleId: plain(v.vehicleId,128), customerId: plain(v.customerId,128), start: plain(v.startDate,40), end: plain(v.endDate,40),
    details: plain(v.details,1500), status: plain(v.status,120), confirmed: flag(v.confirmed), jobCardId: plain(v.jobCardId,128)};
}
function itemRow(v: any, kind: string) {
  return {kind, description: plain(v.description,1000), name: plain(v.name,240),
    partNumber: plain(v.partNumber,80), quantity: scalar(v.quantity), hours: scalar(v.hours),
    amount: scalar(v.amount), rate: scalar(v.rate), unitPrice: scalar(v.unitPrice),
    completed: flag(v.completed), declined: flag(v.approval?.declined),
    authorized: flag(v.approval?.authorized), recommended: flag(v.approval?.recommended),
    employee: plain(v.assignedEmployee?.name)};
}
async function readARI(key: string, route: string, params: Record<string,string> = {}) {
  try {
    const u = new URL("https://api.ari.app" + route);
    for (const [k,v] of Object.entries(params)) u.searchParams.set(k,v);
    const r = await fetch(u.toString(), {method:"GET",headers:{authorization:"Bearer "+key,accept:"application/json"},signal:timeout(),redirect:"error"});
    const data = await r.json().catch(()=>null);
    if (!r.ok) return {error:true,status:r.status,code:safeCode(data?.error?.code)};
    if (!data || typeof data !== "object") return {error:true,status:r.status,code:"invalid_response"};
    return {data};
  } catch { return {error:true,status:0,code:"transport_error"}; }
}
const invalid = (code: string) => ({error:true,code,status:400});
function listPage(result: any, map: (v:any)=>any, filter: (v:any)=>boolean = ()=>true) {
  if(result.error)return result;
  const d=result.data;
  if(!Array.isArray(d.data))return {error:true,status:502,code:"invalid_response"};
  const valid=d.data.filter((v:any)=>v && typeof v==="object" && v.deleted!==true && idOK(v.id));
  return {rows:valid.filter(filter).slice(0,50).map(map),
    total:scalar(d.total),nextCursor:plain(d.nextCursor,8192),limited:valid.length>50 || (Array.isArray(d.warnings)&&d.warnings.length>0)};
}
function closedStatus(v: any) {
  const status=String(v?.status||"").trim().toLowerCase().replace(/[_-]+/g," ").replace(/\s+/g," ");
  return v?.archived===true||/^(?:(?:job(?: card)?|work|appointment|service) )?(?:complete|completed|closed|canceled|cancelled|void|voided|finished|done|delivered|no show)$/.test(status);
}
async function readAction(key: string, body: any, manager: boolean) {
  const cursor = body.cursor;
  if(cursor!=null&&(typeof cursor!=="string"||cursor.length>8192))return invalid("invalid_cursor");
  if(body.action==="vehicles") {
    const vin=typeof body.vin==="string"?body.vin.trim().toUpperCase():"";
    if(!/^[A-HJ-NPR-Z0-9]{5,17}$/.test(vin))return invalid("invalid_vin");
    const p:Record<string,string>={vin,limit:"25"};
    if(cursor)p.cursor=cursor;
    return listPage(await readARI(key,"/v1/vehicles",p),vehicleRow,v=>String(v.vin||"").toUpperCase()===vin);
  }
  const resource=body.resource;
  if(typeof resource!=="string"||!resources.has(resource))return invalid("invalid_resource");
  if(body.action==="items") {
    if(resource==="appointments"||!idOK(body.id))return invalid("invalid_document");
    const route="/v1/"+resource+"/"+encodeURIComponent(body.id);
    if(!manager){
      // Authenticate the selected card against the live record before returning its items.
      const card=await readARI(key,route);
      if(card.error)return card;
      const d=card.data?.data;
      const recon=String(d?.customer?.name||"").trim().toLowerCase()==="recon presale";
      if(!d||d.id!==body.id||d.deleted===true||d.archived===true||(closedStatus(d)&&!recon))
        return {error:true,status:403,code:"staff_record_unavailable"};
    }
    const r=await readARI(key,route+"/items");
    if(r.error)return r;
    const d=r.data?.data;
    if(!d||!Array.isArray(d.parts)||!Array.isArray(d.labor))return {error:true,status:502,code:"invalid_response"};
    const parts=d.parts.filter((v:any)=>v&&typeof v==="object"),labor=d.labor.filter((v:any)=>v&&typeof v==="object");
    return {rows:[...parts.slice(0,100).map((v:any)=>itemRow(v,"part")),...labor.slice(0,100).map((v:any)=>itemRow(v,"labor"))],
      limited:d.truncated===true||parts.length>100||labor.length>100};
  }
  if(body.action!=="list")return invalid("unsupported_action");
  const scope=body.scope;
  if(!["shop","vehicle","recon"].includes(scope))return invalid("invalid_scope");
  const p:Record<string,string>={limit:"25",sort:resource==="appointments"?"startDate":"-dateOrdered"};
  if(scope==="vehicle") {
    if(!idOK(body.vehicleId))return invalid("invalid_vehicle");
    p.vehicleId=body.vehicleId;
    if(resource==="appointments")p.sort="-startDate";
  } else if(scope==="recon") {
    // This is the existing internal ARI client, not a new customer.
    const r=await readARI(key,"/v1/customers",{name:"Recon Presale",limit:"25"});
    if(r.error)return r;
    if(!Array.isArray(r.data?.data))return {error:true,status:502,code:"invalid_response"};
    const matches=r.data.data.filter((v:any)=>v&&idOK(v.id)&&v.deleted!==true&&String(v.name||"").trim().toLowerCase()==="recon presale");
    if(matches.length!==1||r.data.nextCursor)return {error:true,status:409,code:matches.length?"recon_client_ambiguous":"recon_client_not_found"};
    p.customerId=matches[0].id;
  }
  if(scope!=="vehicle"&&resource==="job-cards")p.archived="false";
  if(scope!=="vehicle"&&resource==="appointments"){
    p.startDateFrom=new Date().toISOString();
    p.startDateTo=new Date(Date.now()+7*86400000).toISOString();
  }
  if(cursor)p.cursor=cursor;
  const map=resource==="appointments"?appointmentRow:documentRow;
  const page=listPage(await readARI(key,"/v1/"+resource,p),map,v=>{
    if(scope==="vehicle")return (resource==="appointments"?v.vehicleId:v.vehicle?.id)===p.vehicleId;
    if(scope==="recon")return (resource==="appointments"?v.customerId:v.customer?.id)===p.customerId&&v.archived!==true;
    // Do not send closed shop cards or out-of-window appointments to employees,
    // even if a cursor is replayed with a different filter.
    if(!manager&&scope==="shop"){
      if(closedStatus(v))return false;
      if(resource==="appointments"){
        const start=Date.parse(v.startDate);
        return Number.isFinite(start)&&start>=Date.parse(p.startDateFrom)&&start<=Date.parse(p.startDateTo);
      }
    }
    return true;
  });
  if(!manager&&!page.error&&scope==="shop")page.total=null;
  return page;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = {
    "content-type": "application/json", "cache-control": "no-store", "vary": "Origin",
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS"
  };
  if (origin && origins.has(origin)) headers["access-control-allow-origin"] = origin;
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (origin && !origins.has(origin)) return reply({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);
  const authorized = await authorize(req);
  if (typeof authorized==="number") return reply({ error: authorized === 403 ? "Active staff access required" : authorized === 401 ? "Sign in required" : "Authentication unavailable" }, authorized);
  const manager=authorized==="manager";
  const raw = await req.text();
  if (raw.length > 12000) return reply({ error: "Request too large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid request" }, 400); }
  if (!["status","vehicles","list","items"].includes(body?.action)) return reply({ error: "Unsupported action" }, 400);
  // Only managers may query historical VINs, invoices, estimates or diagnostics.
  // Other active employees have the three operational dashboard views and Job Card details.
  if(!manager){
    const listAllowed=body.action==="list"&&((body.scope==="shop"&&["job-cards","appointments"].includes(body.resource))||(body.scope==="recon"&&body.resource==="job-cards"));
    const itemsAllowed=body.action==="items"&&body.resource==="job-cards";
    if(!listAllowed&&!itemsAllowed)return reply({error:"Manager access required"},403);
  }
  const key = Deno.env.get("ARI_API_KEY")?.trim();
  if (!key) return reply({ configured: false, connected: false, checkedAt: new Date().toISOString(), ...(body.action!=="status"?{error:true,code:"not_configured"}:{}) });
  if(body.action!=="status")return reply(await readAction(key,body,manager));
  const cap = await probe(key, "/v1/capabilities");
  const results: Record<string, Record<string, unknown>> = { capabilities: cap };
  // If this is a scoped key, capability discovery is the appropriate read-only check.
  // Otherwise test the fixed standard read endpoints; never POST or write to ARI.
  if (!cap.ok && ![401, 429, 0].includes(Number(cap.status))) {
    const endpoints: [string, string][] = [
      ["vehicles", "/v1/vehicles?limit=1"], ["invoices", "/v1/invoices?limit=1"],
      ["estimates", "/v1/estimates?limit=1"], ["jobCards", "/v1/job-cards?limit=1"],
      ["appointments", "/v1/appointments?limit=1"]
    ];
    for (let i=0; i<endpoints.length; i+=3) {
      const batch = await Promise.all(endpoints.slice(i,i+3).map(async ([name,path]) => [name, await probe(key,path)] as const));
      for (const [name, status] of batch) results[name] = status;
      if (batch.some(([,r])=>r.status===401||r.status===429)) break;
    }
  }
  return reply({ configured: true, connected: Object.values(results).some(r=>r.ok===true),
    keyMode: cap.ok ? "scoped" : Object.entries(results).some(([k,v])=>k!=="capabilities"&&v.ok) ? "standard-read" : "unverified",
    checkedAt: new Date().toISOString(), results });
});
