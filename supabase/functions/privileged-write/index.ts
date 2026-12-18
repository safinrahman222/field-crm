// Supabase Edge Function: privileged-write
// -----------------------------------------------------------------------------
// Purpose: the two writes that must NOT be freely available to the phone:
//   1. verify_device  - check the device binding during login and write the audit
//   2. write_audit    - append an audit entry for a sensitive action
//
// Why an Edge Function? Row Level Security can guard ordinary records, but the
// audit log is append-only and needs elevated rights. Here we verify the caller's
// JWT first, then call a SECURITY DEFINER database RPC with the service-role key.
// The service-role key is read from the environment only - it is never in the app.
// 【需自行验证】 Supabase injects the SUPABASE_* variables automatically; see
// functions/README.md if you need to set them yourself.

type Json = Record<string, unknown>;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_RESULTS = new Set(['success', 'denied', 'error']);

/** CORS headers driven by configuration, not by trusting any incoming origin. */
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
      'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

/** Reply with JSON and the right CORS headers. */
function jsonResponse(request: Request, status: number, payload: Json): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders(request), 'Content-Type': 'application/json' },
  });
}

/** Read the bearer token, if present. */
function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Verify the JWT with Supabase Auth and return the trusted user id. */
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

/** Call a database RPC with the service-role key (server side only). */
async function callRpc(name: string, args: Json): Promise<Json> {
  const reply = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const text = await reply.text();
  let payload: Json;
  try {
    payload = text ? JSON.parse(text) as Json : {};
  } catch {
    payload = { raw: text.slice(0, 500) };
  }
  if (!reply.ok) throw new Error(`RPC ${name} failed (${reply.status}): ${JSON.stringify(payload)}`);
  return payload;
}

/** Guard against oversized, non-object JSON payloads. */
async function readBody(request: Request): Promise<Json | null> {
  const raw = await request.text();
  if (!raw) return {};
  if (raw.length > 32_000) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Json;
  } catch {
    return null;
  }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return jsonResponse(request, 405, { error: 'Use POST for this function.' });
  }
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return jsonResponse(request, 500, { error: 'Server configuration is incomplete.' });
  }

  // Authentication first: no token, no database call.
  const jwt = bearerToken(request);
  if (!jwt) {
    return jsonResponse(request, 401, { error: 'A bearer token is required.' });
  }
  const userId = await verifyJwt(jwt);
  if (!userId) {
    return jsonResponse(request, 401, { error: 'Invalid or expired session.' });
  }

  const body = await readBody(request);
  if (body === null) {
    return jsonResponse(request, 400, { error: 'Body must be a small JSON object.' });
  }

  const action = body.action;
  if (action !== 'verify_device' && action !== 'write_audit') {
    return jsonResponse(request, 400, {
      error: 'action must be either "verify_device" or "write_audit".',
    });
  }

  try {
    if (action === 'verify_device') {
      const deviceUid = body.deviceUid;
      if (typeof deviceUid !== 'string' || !UUID_PATTERN.test(deviceUid)) {
        return jsonResponse(request, 400, { error: 'deviceUid must be a UUID.' });
      }
      // The user id comes from the verified JWT, NEVER from the request body.
      // This prevents one employee from checking another employee's device.
      const result = await callRpc('check_login_device', {
        p_device_uid: deviceUid,
        p_user_id: userId,
      });
      return jsonResponse(request, 200, { ok: true, result });
    }

    // action === 'write_audit'
    const event = body.event;
    if (typeof event !== 'string' || event.trim() === '' || event.length > 120) {
      return jsonResponse(request, 400, { error: 'event must be 1-120 characters.' });
    }
    const entityType = body.entityType ?? null;
    if (entityType !== null &&
        (typeof entityType !== 'string' || entityType.length > 120)) {
      return jsonResponse(request, 400, { error: 'entityType is invalid.' });
    }
    const entityId = body.entityId ?? null;
    if (entityId !== null &&
        (typeof entityId !== 'string' || !UUID_PATTERN.test(entityId))) {
      return jsonResponse(request, 400, { error: 'entityId must be a UUID.' });
    }
    const resultValue = body.result ?? 'success';
    if (typeof resultValue !== 'string' || !ALLOWED_RESULTS.has(resultValue)) {
      return jsonResponse(request, 400, {
        error: 'result must be success, denied or error.',
      });
    }
    const before = body.before ?? null;
    const after = body.after ?? null;
    if ((before !== null && typeof before !== 'object') ||
        (after !== null && typeof after !== 'object')) {
      return jsonResponse(request, 400, { error: 'before/after must be JSON objects.' });
    }

    // The actor is the verified user id; a caller cannot forge it.
    await callRpc('write_audit', {
      p_event: event.trim(),
      p_entity_type: entityType,
      p_before: before,
      p_after: after,
      p_entity_id: entityId,
      p_result: resultValue,
      p_actor: userId,
    });
    return jsonResponse(request, 200, { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse(request, 500, { ok: false, error: message });
  }
});
