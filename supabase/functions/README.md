# Edge Functions — deployment guide

Two small server-side helpers live here. Neither contains a key or password.

| Function | What it does | Called by |
|----------|--------------|-----------|
| `evaluate-alerts` | Runs the COM-04 rule engine once (SQL function `evaluate_alert_rules`) | A scheduler, or an admin in the web console |
| `privileged-write` | Checks device binding at login, or appends an immutable audit entry | The PWA / web console |

## 1. Before you deploy

You need the Supabase CLI and a linked project. From the `crm-app` folder:

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
```

`YOUR_PROJECT_REF` is the short id from your Supabase project settings. It is not
in this repository. 【需自行验证 current CLI command names】

## 2. Secrets (environment variables)

Supabase normally injects these automatically into every Edge Function:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Do **not** paste the service-role key into a file, a `.env.local`, or a client bundle.
If your setup does not inject them, set them in the Supabase dashboard or with:

```bash
supabase secrets set SUPABASE_URL=https://YOUR_PROJECT.supabase.co
supabase secrets set SUPABASE_ANON_KEY=YOUR_ANON_KEY
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```

Two extra settings are needed for this project:

```bash
supabase secrets set CRON_SECRET=a-long-random-string-you-make-up
supabase secrets set ALLOWED_ORIGIN=https://your-pwa-domain.example
```

- `CRON_SECRET` is a bearer-like secret only your scheduler knows. Pick a long random
  value; treat it like a password and store it in your scheduler's secret store.
- `ALLOWED_ORIGIN` is the exact web address of your deployed PWA. Requests from any
  other origin get `Access-Control-Allow-Origin: null`, so a random website cannot
  use your function. If you leave it unset, CORS echoes the caller's origin.

Run `supabase secrets list` to confirm the names are present (values are hidden).

## 3. Deploy

From the `crm-app` folder:

```bash
supabase functions deploy evaluate-alerts --no-verify-jwt
supabase functions deploy privileged-write
```

Why `--no-verify-jwt` for `evaluate-alerts`: a scheduler has no user JWT, it sends
`x-cron-secret` instead. The function does its own verification (cron secret **or** an
admin JWT), so skipping the gateway check is intentional and safe. 【需自行验证 the
exact flag name in your CLI version — older versions use `--verify-jwt=false`】

`privileged-write` is deployed with the default gateway JWT verification **and**
verifies the JWT again inside the function (defence in depth).

## 4. Call examples

Evaluate alerts from a scheduler (e.g. every 30 minutes):

```bash
curl -X POST \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: $CRON_SECRET" \
  -d '{}' \
  https://YOUR_PROJECT.supabase.co/functions/v1/evaluate-alerts
```

Or as an admin from the web console, with the normal Supabase session token in the
`Authorization: Bearer ...` header.

Check a device during login (called by `authRepo.verifyDeviceBinding`):

```json
POST /functions/v1/privileged-write
Authorization: Bearer <user access token>
{ "action": "verify_device", "deviceUid": "a-valid-uuid" }
```

Append an audit entry for a sensitive action:

```json
POST /functions/v1/privileged-write
Authorization: Bearer <user access token>
{
  "action": "write_audit",
  "event": "employee_deactivated",
  "entityType": "profiles",
  "entityId": "a-valid-uuid",
  "before": { "is_active": true },
  "after": { "is_active": false },
  "result": "success"
}
```

The `actor` is always taken from the verified token — a caller cannot claim to be
someone else.

## 5. Checking that deployment worked

- A request with no token should return **401**.
- A normal employee calling `evaluate-alerts` should return **403**.
- An admin calling it should return JSON containing `rules_evaluated`.
- `dryRun: true` in the body validates the request without writing notifications.

If you see a CORS error in the browser, recheck `ALLOWED_ORIGIN` (exact scheme, host
and port) and redeploy.
