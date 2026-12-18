# Supabase setup — Field Employee CRM (plain English)

This folder is the **database half** of the app. It creates the tables, the security
rules (Row Level Security), the automatic calculations, the reference data and two
small server-side helpers.

> **No real credentials are present anywhere in this repository.** You must create
> your own free Supabase project and supply its URL and keys yourself. Never commit
> a service-role key, a password, or a `.env.local` file.

---

## 1. What is in this folder

```
supabase/
├── migrations/
│   ├── 0001_extensions.sql          optional database toolboxes
│   ├── 0002_enums.sql               fixed dropdown value types
│   ├── 0003_org_people.sql          organisation, employees, roles, devices
│   ├── 0004_masters.sql             territories, shifts, holidays, geofences, picklists
│   ├── 0005_customers.sql           customers, contacts, leads
│   ├── 0006_planning.sql            beat plans and beat entries
│   ├── 0007_attendance.sql          attendance, punches, exceptions
│   ├── 0008_visits.sql              visits and photo/PDF evidence
│   ├── 0009_work.sql                tasks, activities, daily reports
│   ├── 0010_workflow.sql            approvals and the immutable approval log
│   ├── 0011_comms.sql               notifications and alert rules
│   ├── 0012_system.sql              audit log and sync receipt ledger
│   ├── 0013_functions_triggers.sql  helpers, RPCs, triggers, finance views, grants
│   ├── 0014_rls_policies.sql        all row-level security policies
│   ├── 0015_storage.sql             private evidence bucket and its object policies
│   ├── 0016_approval_producer.sql    approval-inbox triggers + client audit RPC
│   └── 0017_integrity_guards.sql    clock-out guard + server-side GPS checks
├── seed.sql                         safe-to-rerun reference data (no personal data)
├── functions/                       the two Edge Functions (see functions/README.md)
├── config.toml                      local CLI settings
└── README.md                        this file
```

All 17 migrations are **idempotent**: running them twice does not create duplicates
or errors. The seed file is idempotent too.

---

## 2. Create and link a Supabase project

1. Sign up at <https://supabase.com> and create a **free** project. Choose the region
   closest to your field team (region cannot be changed later). Email/password login
   works immediately; phone OTP needs an SMS provider you configure yourself.
2. Install the Supabase CLI 【需自行验证 current install command for your OS】.
3. From the `crm-app` folder, log in and link your project:

   ```bash
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   ```

   `YOUR_PROJECT_REF` is shown in **Project Settings → General → Reference ID**.

4. Put your project URL and **anon** key into `crm-app/.env.local` (the file is
   git-ignored). The anon key is public by design; RLS is the real security barrier:

   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
   ```

   The **service-role key must never appear in `.env.local`** or any client file.

---

## 3. Apply the migrations

Choose one path.

### Path A — CLI (recommended)

```bash
supabase db push
```

This applies all migrations in filename order to the hosted project.

### Path B — SQL editor (no CLI)

Open **SQL Editor** in the Supabase dashboard and paste the contents of each file
**in numeric order, one at a time**, pressing Run after each:

`0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007 → 0008 → 0009 → 0010 → 0011 → 0012 → 0013 → 0014 → 0015 → 0016 → 0017`

Order matters: `0014_rls_policies.sql` policies the tables created by earlier files;
`0015_storage.sql`, `0016_approval_producer.sql` and `0017_integrity_guards.sql` all
call helpers such as `public.has_role()`, `public.get_report_ids()` and
`public.raise_approval()` that are created in `0013`.

### Verify the schema

Run this in the SQL editor. It should return **zero rows** — every table must have
Row Level Security enabled:

```sql
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public' AND rowsecurity = false;
```

You can also count what was created:

```sql
SELECT (SELECT count(*) FROM information_schema.tables
         WHERE table_schema='public' AND table_type='BASE TABLE') AS tables,
       (SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies;
-- Expected: 32 tables and roughly 80+ policies.
```

---

## 4. Load the reference data

In the SQL editor, paste and run the whole contents of `seed.sql`. It is safe to run
again. It adds:

- one organisation (placeholder name — rename it later in the admin console)
- the five roles with default menus and data scopes
- one default shift, three leave types
- all dropdown lists (visit purpose, outcome, field-punch reason, objection,
  rejection reason, miss reason, task priority)
- one default rule for each of the seven alert types

It deliberately adds **no employees and no customers**. You create real people next.

---

## 5. Create the first admin (no fake data is shipped)

1. In the Supabase dashboard go to **Authentication → Users → Add user**, enter a
   real email and password, and copy the new user's UUID.
2. In the SQL editor, create the matching employee record. Replace the placeholders
   with your real values, then run:

   ```sql
   SELECT public.create_employee_profile(
     p_user_id       := 'PASTE_THE_AUTH_USER_UUID',
     p_employee_code := 'ADMIN-001',
     p_full_name     := 'Your Real Name',
     p_email         := 'your-real-email@example.com',
     p_role          := 'admin'
   );
   ```

   This sets the organisation from the server, never from the browser. The account
   starts with status `invited`; the admin can set it to `active` in the app.

3. Register the admin's phone as a device when you sign in. Then approve that device
   from the SQL editor (or the admin device-review screen once built):

   ```sql
   UPDATE public.devices
      SET binding_status = 'approved', approved_by = 'PASTE_THE_AUTH_USER_UUID'
    WHERE user_id = 'PASTE_THE_AUTH_USER_UUID';
   ```

   Only one approved device per user is allowed.

---

## 6. Deploy the two Edge Functions

See **`functions/README.md`** for the complete guide. Short version, from `crm-app`:

```bash
supabase functions deploy evaluate-alerts --no-verify-jwt
supabase functions deploy privileged-write
supabase secrets set CRON_SECRET=a-long-random-value-you-choose
supabase secrets set ALLOWED_ORIGIN=https://your-pwa-domain.example
```

Then point a scheduler (or a scheduled CI job) at `evaluate-alerts` with the
`x-cron-secret` header, for example once every 30 minutes. Free-tier scheduling
limits vary — check your plan 【需自行验证】.

---

## 7. Quick RLS check (2 minutes)

The SQL editor runs as the database owner, which bypasses RLS. To test as a normal
user you must switch roles and set a fake JWT claim for the session only:

```sql
-- Replace with a real profile UUID you created above.
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'PASTE_AN_EMPLOYEE_UUID';  -- see note below
SELECT count(*) AS rows_this_user_can_see FROM public.punches;
ROLLBACK;
```

Run the same query with a second employee's UUID. An employee must see only their
own rows. A manager must see their own rows plus direct and indirect reports.

> 【需自行验证】 Some Supabase versions read the user id from
> `request.jwt.claims` (a JSON object) instead of `request.jwt.claim.sub`.
> If the query above returns an error or all rows, try:
> `SET LOCAL request.jwt.claims = '{"sub":"PASTE_AN_EMPLOYEE_UUID"}';`

Additional checks worth doing:

- Try to `INSERT` a punch with someone else's `employee_id` → must be denied (42501).
- Try to `UPDATE public.audit_log` → must be refused by the immutable guard trigger.
- Read `public.v_finance_profile` as a non-finance user → zero rows.
- Try to `INSERT` a customer with `source='master'` as an employee → must be denied.

---

## 8. Good to know

- **org_id cannot be spoofed.** A trigger replaces any client-supplied `org_id` with
  the caller's real organisation on insert, and refuses changes on update.
- **Original device time is preserved.** Punches and visits store `device_ts` and
  `device_tz_offset` exactly as the phone sent them; the server adds `server_ts`.
- **Approvals are one transaction.** Deciding an approval writes the immutable audit
  entry, updates the request, notifies the requester and recalculates attendance.
- **A remark is mandatory.** The decision trigger rejects an empty remark even if a
  client tries to skip the UI validation.
- **Finance reads approved data only** through `v_finance_profile`,
  `v_finance_approved_attendance` and `v_finance_approved_reports`. It has no direct
  access to raw punches, visits or customers.
- **Auditor is read-only everywhere** — there is no INSERT/UPDATE/DELETE policy for
  that role on any table.
- **`FORCE ROW LEVEL SECURITY` is intentionally not used**, because the privileged
  SECURITY DEFINER functions that write audit and computed rows are owned by the
  table owner; forcing RLS would block them. All app users connect as the
  `authenticated` role, so RLS still applies to every real request. 【需自行验证】

### 8.1 Evidence photos and PDFs (Storage bucket)

`0015_storage.sql` creates one **private** bucket named `evidence`
(`public = false`, so no anonymous web address can open a file). There is exactly
one path convention, used by both the bucket policies and the
`visit_evidence.storage_path` column:

```
evidence/<auth.uid()>/<generated-uuid-filename>
```

For example: `evidence/3f2a...c91/9b7d...123.jpg`. The first folder is the uploading
user's id. The client only needs `auth.uid()` to build it, and must save the same
relative string (`<uid>/<filename>`) into `visit_evidence.storage_path` so the RLS
policy in `0014` accepts the row. Generate the filename with `crypto.randomUUID()`
plus the real extension; keep the file type and size checks in the app (§7.6:
compress/resize photos before upload).

Who can do what:

| Action | Rule |
|--------|------|
| Read | the uploader; managers for their direct/indirect reports; admins and auditors for all evidence |
| Upload | only into your own `<uid>/` folder |
| Edit / rename | only inside your own `<uid>/` folder (cannot move a file to someone else's folder) |
| Delete | only your own `<uid>/` folder |

To verify an upload after applying migration `0015`:

1. Sign in as a real employee with an approved device, open a client visit and take
   a photo. The app should upload it to `evidence/<your-user-id>/<uuid>.jpg` and the
   visit evidence row should save without an RLS error.
2. In the SQL editor, check the object was stored under the right folder:

   ```sql
   SELECT name, owner, created_at
   FROM storage.objects
   WHERE bucket_id = 'evidence'
   ORDER BY created_at DESC LIMIT 10;
   ```

   The first path segment of `name` must equal the `owner` user id.
3. Sign in as a second employee: they must not see the first employee's file.
4. Try uploading to `evidence/<someone-else's-id>/test.jpg`: it must be denied.

If an upload fails with a 403, check that the app path has **exactly** one leading
user-id folder and that the user is signed in (a null `auth.uid()` never matches).

### 8.2 Approval inbox and the singular subject_type canon

`0016_approval_producer.sql` adds two AFTER INSERT triggers that automatically call
`public.raise_approval()`:

| Trigger | Fires on | Condition |
|---------|----------|-----------|
| `trg_punch_exception_approval_producer` | `public.punch_exceptions` | status `pending` and request_type in `geofence_exception`, `field_punch`, `regularization` |
| `trg_customer_approval_producer` | `public.customers` | `source='field_registration'` and `registration_status='pending'` |

Because they run on the server, offline rows arriving later through the sync outbox
also produce an approval. Both are defensive: they skip when the requester is NULL or
has no profile, skip when a pending approval already exists for the same subject
(idempotent replay), and turn any error into a WARNING so a punch or a customer insert
is never rolled back. `geofence_exception` maps to the `attendance_exception`
approval_type because the two enums have different value sets.

**CANONICAL `approvals.subject_type` values — SINGULAR:**

```
'punch_exception'      -> public.punch_exceptions row
'customer'            -> public.customers row
'daily_sales_report'  -> public.daily_sales_reports row
```

`trg_approval_decided()` in `0013` and its `approval_audit.evidence_snapshot` CASE
match these strings exactly. Plural values (`punch_exceptions`, `customers`) will
silently break the decision handler — the frontend must use the singular set.

### 8.3 Client audit writes (client_write_audit)

`public.write_audit()` is intentionally revoked from PUBLIC and granted only to the
service role, so a browser cannot call it directly. `0016` adds the narrow wrapper
`public.client_write_audit(p_event, p_entity_type, p_before, p_after, p_entity_id,
p_result)`, granted to `authenticated`. It validates the input, then calls
`write_audit()` with `p_actor := auth.uid()` — the actor is always derived from the
verified session, never accepted from the client.

The PWA must call **exactly** this RPC with **exactly** these parameter names:

```ts
await supabase.rpc('client_write_audit', {
  p_event: 'login_success',
  p_entity_type: 'profiles',
  p_before: null,
  p_after: null,
  p_entity_id: null,
  p_result: 'success',
});
```

There is no `p_entity` parameter and no `audit_event` table; the broken outbox
fallback that tried to insert into a nonexistent table must be removed.

### 8.4 Server-side integrity guards (0017)

- `trg_block_clockout_while_visit_open` (BEFORE INSERT on `punches`, function
  `fn_block_clockout_while_visit_open`) blocks a clock-out whenever that employee
  has an open visit. This makes ATT-02 AC2 authoritative for offline-synced punches
  too; the error code is `23514`.
- `trg_validate_geo_claims` (BEFORE INSERT OR UPDATE on both `punches` and `visits`,
  function `fn_validate_geo_claims`, using `fn_haversine_m`) recomputes the distance
  from the real geofence centre (`geofences.center_lat/center_lng/radius_m`) or the
  customer's geo-pin (`customers.geo_lat/geo_lng/validation_radius_m`). It overwrites
  `distance_from_center_m` / `distance_from_pin_m` with the server value; a forged
  `geofence_result='inside'` is downgraded to `'outside'`, and a visit outside the pin
  radius gets `deviation_flag=true`. Both cases add a `server_validation` key to
  `integrity_signals` so reviewers can see why. Validation never aborts an insert.

---

## 9. What still needs a real project to verify

These files were syntax-checked with a PostgreSQL parser, but a parser cannot prove
runtime behaviour. On your real project, confirm:

1. All 17 migrations apply in order with no errors (especially trigger creation).
2. `auth.uid()` reads the JWT claim correctly with your Supabase version (section 7).
3. The three finance views return rows only for finance users.
4. The two Edge Functions deploy and pass the 401/403/200 checks in `functions/README.md`.
5. The `evidence` bucket exists and `storage.foldername(name)` behaves as expected on
   your Supabase version 【需自行验证】 — the quick upload check in section 8.1 proves it.
6. Free-tier quotas for database size, storage and Edge Function invocations suit
   your team size 【需自行验证 current limits】.

If a migration fails, copy the exact error message (including the migration number)
and send it to the development team — do not edit the migration file by hand halfway
through, because a partial apply must be reset cleanly.
