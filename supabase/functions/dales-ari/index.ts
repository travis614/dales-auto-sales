// Manager-authenticated, read-only ARI capability check.
// ARI_API_KEY stays in the Supabase runtime. No ARI records or key are returned.
const origins = new Set(["https://dealsatdales.com", "https://www.dealsatdales.com"]);
const safeCode = (x: unknown): string =>
  typeof x === "string" && /^[a-z_]{1,75}$/.test(x) ? x : "unknown";
const allowedName = (x: unknown): x is string =>
  typeof x === "string" && /^[a-zA-Z][a-zA-Z0-9_.:-]{0,99}$/.test(x);
const timeout = () => AbortSignal.timeout(8500);

async function authorize(req: Request): Promise<number> {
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
    return await role.json() === "manager" ? 200 : 403;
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
  if (authorized !== 200) return reply({ error: authorized === 403 ? "Manager access required" : authorized === 401 ? "Sign in required" : "Authentication unavailable" }, authorized);
  const raw = await req.text();
  if (raw.length > 1000) return reply({ error: "Request too large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return reply({ error: "Invalid request" }, 400); }
  if (body?.action !== "status") return reply({ error: "Unsupported action" }, 400);
  const key = Deno.env.get("ARI_API_KEY")?.trim();
  if (!key) return reply({ configured: false, connected: false, checkedAt: new Date().toISOString() });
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
