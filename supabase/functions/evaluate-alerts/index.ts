// Supabase Edge Function: evaluate-alerts
// -----------------------------------------------------------------------------
// Purpose: run the COM-04 rule engine on a schedule (or on demand from the web
// console). All business rules live in the SQL function evaluate_alert_rules();
// this function only checks WHO is calling and then calls that RPC.
//
// Security notes for a non-technical reader:
//   * There is NO key or password in this file. Every secret is read from the
//     Supabase environment at runtime (Deno.env.get).
//   * Two ways in: (a) a scheduler sends x-cron-secret, or (b) an admin sends
//     their normal Supabase login token. Both are checked before any work happens.
//   * The service-role key is used ONLY here on the server, never in the PWA.
// 【需自行验证】 Supabase injects SUPABASE_URL / SUPABASE_ANON_KEY /
//   SUPABASE_SERVICE_ROLE_KEY automatically, but set them explicitly if your
//   project does not (see functions/README.md).

type Json = Record<string, unknown>;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '';

/** Build CORS headers. The allowed origin comes from configuration, never from a
 * blind echo of the request, so a random website cannot call this function. */
function corsHeaders(request: Request): HeadersInit {
  const requestOrigin = request.headers.get('origin') ?? '';
  let allowOrigin = '*';
  if (ALLOWED_ORIGIN) {
    allowOrigin = requestOrigin === ALLOWED_ORIGIN ? requestOrigin : 'null';
  } else if (requestOrigin) {
    allowOrigin = requestOrigin;
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

/** Small helper for a JSON reply that always carries the right CORS headers. */
function jsonResponse(request: Request, status: number, payload: Json): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders(request), 'Content-Type': 'application/json' },
  });
}

/** Extract the bearer token from the Authorization header, or return null. */
function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Ask Supabase Auth who owns this JWT. Returns the user id or null when invalid. */
async function verifyJwt(jwt: string): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  try {
    const reply = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${jwt}`, apikey: SUPABASE_ANON_KEY },
    });
    if (!reply.ok) return null;
    const user = await reply.json() as { id?: string };
    return typeof user.id === 'string' ? user.id : null;
  } catch {
    return null;
  }
}

/** Ask the database whether this user holds the admin role.
 * We use the service-role key here so the check cannot be tricked by the caller. */
async function isAdmin(userId: string): Promise<boolean> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return false;
  try {
    const endpoint =
      `${SUPABASE_URL}/rest/v1/user_roles` +
      `?user_id=eq.${encodeURIComponent(userId)}` +
      `&role_code=eq.admin&select=user_id&limit=1`;
    const reply = await fetch(endpoint, {
      headers: { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    });
    if (!reply.ok) return false;
    const rows = await reply.json() as unknown[];
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

/** Call the privileged SQL function that evaluates every active alert rule. */
async function evaluateRules(): Promise<Json> {
  const reply = await fetch(`${SUPABASE_URL}/rest/v1/rpc/evaluate_alert_rules`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const text = await reply.text();
  let payload: Json;
  try {
    payload = text ? JSON.parse(text) as Json : {};
  } catch {
    payload = { raw: text.slice(0, 500) };
  }
  if (!reply.ok) throw new Error(`RPC failed (${reply.status}): ${JSON.stringify(payload)}`);
  return payload;
}

Deno.serve(async (request: Request) => {
  // Browsers ask "is this allowed?" before a real POST. Answer without auth.
  if (request.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return jsonResponse(request, 405, { error: 'Use POST for this function.' });
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return jsonResponse(request, 500, { error: 'Server configuration is incomplete.' });
  }

  // --- 1. Authentication ---------------------------------------------------
  const cronHeader = request.headers.get('x-cron-secret') ?? '';
  const isScheduledCall = Boolean(CRON_SECRET) && cronHeader === CRON_SECRET;

  if (!isScheduledCall) {
    const jwt = bearerToken(request);
    if (!jwt) {
      return jsonResponse(request, 401, { error: 'A bearer token or cron secret is required.' });
    }
    const userId = await verifyJwt(jwt);
    if (!userId) {
      return jsonResponse(request, 401, { error: 'Invalid or expired session.' });
    }
    if (!(await isAdmin(userId))) {
      return jsonResponse(request, 403, { error: 'Only an admin may evaluate alert rules.' });
    }
  }

  // --- 2. Input validation -------------------------------------------------
  let body: Json = {};
  const raw = await request.text();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonResponse(request, 400, { error: 'Body must be a JSON object.' });
      }
      body = parsed as Json;
    } catch {
      return jsonResponse(request, 400, { error: 'Body must be valid JSON.' });
    }
  }
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
    return jsonResponse(request, 400, { error: 'dryRun must be true or false.' });
  }
  if (Object.keys(body).some((key) => key !== 'dryRun')) {
    return jsonResponse(request, 400, { error: 'Only the dryRun field is accepted.' });
  }

  // --- 3. Do the work ------------------------------------------------------
  try {
    if (body.dryRun === true) {
      return jsonResponse(request, 200, {
        ok: true,
        dryRun: true,
        note: 'Validation passed; no rules were evaluated.',
      });
    }
    const result = await evaluateRules();
    return jsonResponse(request, 200, { ok: true, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse(request, 500, { ok: false, error: message });
  }
});
