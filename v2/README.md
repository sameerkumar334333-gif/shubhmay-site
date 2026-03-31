# ShubhMay site v2 (Node + static)

Express serves `public/` and Razorpay checkout + tracking APIs. Commerce data lives in **Supabase schema `v2`** (see `supabase/sql/schema.sql`).

## Setup (Supabase + schema `v2`)

Commerce tables live only in **`v2`** (not `public`).

1. Install CLI deps: `npm install`
2. Link your hosted project (one-time): `npx supabase login` then `npx supabase link --project-ref YOUR_PROJECT_REF`
3. Push migrations: `npm run db:push` (or `npx supabase db push`)
4. **Expose schema `v2` for REST / PostgREST** (required for the Node server’s `fetch` calls with `Accept-Profile: v2`):
   - Open **`https://supabase.com/dashboard/project/<YOUR_PROJECT_REF>/settings/api`** (replace `<YOUR_PROJECT_REF>` — e.g. from **Project Settings → General → Reference ID**).
   - On that **API** page, find **Exposed schemas** (sometimes under **Data API** or scroll past Project URL / keys). Add **`v2`** and save.
   - If you still don’t see it: use the dashboard **search** (top) for **“schema”** or **“Exposed”**, or see [Using custom schemas](https://supabase.com/docs/guides/api/using-custom-schemas).
5. Copy `.env.example` → `.env` — set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SCHEMA=v2`, Razorpay keys, optional `ADMIN_SECRET`.

**Local Supabase:** `npm run supabase:start` then `npm run db:reset` applies migrations to local Postgres. `supabase/config.toml` includes **`v2`** in `[api].schemas` for local API.

## Local run

```bash
cd v2
npm install
npm start
```

- **`GET /api/health`** — Supabase + Razorpay + admin flags.
- **Razorpay:** `GET /api/checkout/kundli/config`, `POST /api/checkout/kundli/order`, `POST /api/checkout/kundli/verify`, `POST /api/webhooks/razorpay`.
- **Tracking:** `POST /api/track/lead`, `POST /api/track/checkout-event`.
- **Admin:** `GET /api/admin/orders|customers|leads|abandoned-checkouts` with header `X-Admin-Secret`.

## VPS

Use PM2 + reverse proxy (nginx/Caddy) to `http://127.0.0.1:3000`.
