# Field Employee CRM — PWA (MVP, 66 P0 functions)

A geo-verified CRM for field sales and service teams. One tap at the gate proves attendance; one tap at the client proves the visit. Every report, approval and export is built on those two trusted events.

- **Frontend:** React + Vite + TypeScript PWA (installable on iOS/Android), Tailwind CSS, TanStack Query + Zustand, Dexie.js (IndexedDB) offline outbox, Supabase JS SDK, Leaflet + OpenStreetMap (admin geo-pin picker only), jsPDF + autoTable (PDF), a dependency-free XLSX writer (`src/lib/xlsxWriter.ts`) plus CSV fallback (Excel export).
- **Backend:** Supabase free tier (PostgreSQL + Auth + Storage + RLS). The SQL migrations and Edge Functions live in the sibling [`supabase/`](./supabase/) folder.
- **UI language:** English throughout; international date/time/number formats.
- **Scope:** 66 P0 functions across 11 modules. P1/P2 functions are deliberately out of scope.

> All configuration is via environment variables. **No keys or endpoints are hardcoded.** `.env.local` is gitignored.

---

## 1. Requirements

- **Node.js:** 20 or newer (required by react-router-dom 7; Node 20 LTS or 22 LTS). Check with `node --version`.
- **npm:** 9 or newer.
- **Supabase project:** free tier is enough to start. You create it yourself; no credentials ship with this repo.
- **HTTPS:** required for browser geolocation in production (localhost is exempt during development).

---

## 2. Quick start (5 minutes)

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template
cp .env.example .env.local
#    (on Windows: copy .env.example .env.local)

# 3. Edit .env.local and paste your own Supabase URL + anon key
#    VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
#    VITE_SUPABASE_ANON_KEY=<your-public-anon-key>

# 4. Start the dev server
npm run dev
```

Open **http://localhost:5173**. Without `.env.local` the app runs in **demo mode** — the whole UI is explorable and offline features work, but sign-in and live data are disabled.

Other scripts:

```bash
npm run build        # TypeScript check + production build into dist/
npm run preview      # Preview the production build locally
npm run typecheck    # TypeScript check only
npm run generate-icons  # Regenerate the PWA icons in public/icons/
```

---

## 3. Supabase setup

### 3.1 Create the project

1. Create a project at [supabase.com](https://supabase.com) (choose any region; it does not affect code).
2. Go to **Project Settings → API** and copy the **Project URL** and the **anon / public key**.
3. Paste them into `crm-app/.env.local` (never into a tracked file).
4. **Never** put the `service_role` key in the frontend — it bypasses Row Level Security and must stay server-side.

### 3.2 Apply the database migrations

The migrations were written by the database worker in `crm-app/supabase/`. From a terminal with the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) installed:

```bash
# Link your local folder to your hosted project (asks for the project ref)
supabase link --project-ref <your-project-ref>

# Apply all migrations (0001 … 0015) in numeric order
supabase db push
```

Alternatively, paste each migration file in numeric order into the Supabase SQL Editor and run it. Migration `0015` creates the private `evidence` Storage bucket and its policies.

Then run `supabase/seed.sql` in the SQL Editor to load roles, picklists, a default shift and alert rules (all seeds use `ON CONFLICT DO NOTHING`, so re-running is safe).

### 3.3 Create the first user

There is **no open self-registration**. In Supabase **Authentication → Users**, add a user (email + password), then insert a matching row into `profiles` with the same `id`, an `employee_code`, and a `user_roles` row. Assign at least one territory via `user_territories` so the employee can see customers. Set the employee's device to `approved` in `devices` after it registers on first login.

### 3.4 Email OTP and phone OTP

- **Email/password** works out of the box.
- **Email OTP** works with Supabase Auth defaults.
- **Phone/SMS OTP requires you to configure an SMS provider** in Supabase (and add billing). Until then, use email sign-in; the app shows a clear message if phone OTP is attempted.

---

## 4. PWA install & offline testing

1. Run `npm run build && npm run preview` (or deploy `dist/` to any HTTPS host).
2. On Android Chrome: open the site → menu → **Install app**.
3. On iOS Safari: open the site → **Share → Add to Home Screen**.
4. Offline smoke test: sign in once online (the day pack is cached), switch on airplane mode, open **Today's Beat** (last plan still shows), record a punch (**Pending sync** banner appears), switch airplane mode off → the punch uploads with its original device timestamp and the banner clears. **Sync Status** shows pending/failed/conflict counts.

**Important:** the service worker precaches the app shell and the "day pack"; it does not cache arbitrary data. The offline queue lives in IndexedDB via Dexie and survives an app restart.

---

## 5. Security notes

- **RLS is the real barrier.** UI menu filtering is a convenience only. Every table has Row Level Security policies; an employee cannot see another employee's records by changing a URL id.
- **Secrets:** only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are in the client. The anon key is public by design. No service-role key, SMS credentials or tokens are in the repo or the bundle.
- **Input validation:** Zod schemas validate form and repository payloads; Supabase parameterizes all queries (no string concatenation).
- **XSS:** React escapes output by default; `dangerouslySetInnerHTML` is never used.
- **File uploads:** JPEG/PNG/WebP/PDF only, validated by MIME **and** extension; max 10 MB/file and 10 files/visit; names are regenerated as UUIDs. Evidence is uploaded to the private `evidence` bucket at `<uid>/<uuid>.<ext>` and read back via signed URLs.
- **Audit:** approval decisions, employee deactivation, role changes and exports require confirmation and write an immutable audit entry.
- **Device binding:** one approved device per account. On iOS/desktop there is no hardware ID; the app uses a generated UUID plus weak fingerprint, and clearing site data requires admin re-registration (documented limitation).
- **Local data:** the offline queue holds business payloads only — no passwords, tokens or service-role keys.

---

## 6. Known limitations (honest, from the design)

1. **Mock-location / root detection:** a browser PWA cannot read native mock-location flags or detect root/jailbreak. The app records client heuristics (implausible accuracy, emulator user-agent hints) and flags suspicious punches for review. iOS deliberately restricts mock-location detection.
2. **Background location:** not reliably available to a browser PWA. Location-based reminders work only while the app is in the foreground; time-based alerts are evaluated on open / by a scheduled function.
3. **Device ID on iOS:** no IMEI/Android ID; the generated UUID can be lost when site data is cleared → admin re-registration needed.
4. **Phone OTP:** needs a user-configured SMS provider.
5. **Phase 2 features:** orders, collections, expense claims, selfie verification, leave workflow, lead pipeline, map view and ERP/HRMS integrations are out of scope; foundations are reserved in the schema.
6. **Formal accessibility audit** is out of MVP scope; WCAG 2.1 AA is targeted where feasible (contrast, ≥44 px tap targets, icon+label, ARIA labels).
7. **Supabase free-tier quotas** (database size, storage, edge invocations) apply; project pause after inactivity is possible — see Supabase docs for current numbers 【需自行验证】.

---

## 7. Directory structure (frontend)

```
crm-app/
├── public/
│   ├── manifest.webmanifest        # PWA install metadata
│   ├── offline.html                # offline fallback shell
│   └── icons/                      # 192/512 PNG + maskable icons
├── src/
│   ├── main.tsx / App.tsx          # bootstrap, providers, router
│   ├── routes/                     # router + role guards
│   ├── components/                 # shared UI (Button, Input, AppShell, ...)
│   ├── features/                   # one folder per module (all 66 functions)
│   │   ├── auth/ dashboard/ beat/ attendance/ visits/
│   │   ├── customers/ leads/ tasks/ approvals/ reports/
│   │   └── notifications/ admin/ profile/ sync/
│   ├── services/                   # supabaseClient, permissions, geo, audit, notifications
│   ├── repositories/               # typed data access for every entity
│   ├── sync/                       # Dexie local DB + ordered outbox engine
│   ├── lib/                        # Zod validation, errors, format, export, constants
│   ├── hooks/                      # useAuth, useOnline, useSync, useRole, useGeolocation, useBeat
│   ├── store/                      # Zustand session/UI store
│   ├── styles/                     # global CSS + design tokens
│   └── types/                      # DB row types + domain view models
├── supabase/                       # migrations, seed, Edge Functions (separate worker)
├── scripts/generate-icons.mjs      # deterministic PWA icon generator
└── README.md
```

---

## 8. Function-to-screen traceability (66 P0)

| Module | Functions | Screens / files |
|--------|-----------|-----------------|
| M01 Auth & Profile (8) | AUTH-01/03/04/05, PRO-01/03/04/05 | `features/auth/*`, `features/profile/*` |
| M02 Attendance (12) | ATT-01/02/04/06/07/08/09/10/11/12/13/15 | `features/attendance/*`, `features/sync/*` |
| M03 Visits (11) | VIS-01/02/03/04/05/06/08/09/10/13/14 | `features/beat/*`, `features/visits/*` |
| M04 Customers (4) | CUS-01/02/03/06 | `features/customers/*` |
| M05 Leads (1) | LED-01 | `features/leads/LeadCapture.tsx` |
| M06 Tasks (7) | TSK-01/02/03/04/06/07/08 | `features/tasks/*` |
| M09 Approvals (3) | APR-01/02/05 | `features/approvals/*` |
| M10 Reporting (6) | REP-01/02/03/04/05/08 | `features/dashboard/*`, `features/reports/*` |
| M11 Comms (2) | COM-01/04 | `features/notifications/*` |
| M12 Admin (8) | ADM-01/02/03/04/06/08/09/10 | `features/admin/*` |
| M13 Integration/Security (4) | INT-04/05/06/07 | `sync/engine.ts`, `services/geo.ts`, `features/profile/ConsentSettings.tsx` |

Total = 8+12+11+4+1+7+3+6+2+8+4 = **66**.

---

## 9. Publish to GitLab (run these yourself, with your own credentials)

Replace `<namespace>` and `<repo>` with your GitLab project path. **No credentials are stored in this repo.**

```bash
cd crm-app

git init
git remote add origin https://git.huansi.net/<namespace>/<repo>.git
git add .
git commit -m "Initial Field Employee CRM MVP (66 P0 functions)"
git branch -M main
git push -u origin main
```

If GitLab asks for authentication, use a Personal Access Token as the password (never share it). Verify `.env.local` is NOT tracked:

```bash
git status --ignored | grep .env.local   # should show as ignored
```

---

*End of README — built from `docs/00-requirements-confirmation.md`, `docs/01-Product-Requirements-Specification.md` and `docs/02-Product-Technical-Design.md`.*
