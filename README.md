# ShubhMay site (Node + static HTML)

**Stack:** Express serves `public/` (HTML/CSS/JS) plus Razorpay checkout, webhooks, tracking, and admin APIs. Data in **Supabase** (schema name `v2` in config — not the same as this repo layout).

This is **not** a Next.js app and **not** PHP. If you migrate to Next.js later, replace this server with App Router + API routes or a separate backend.

## Setup (Supabase + schema `v2`)

Commerce tables live in the **`v2`** Postgres schema (see migrations under `supabase/migrations/`).

1. `npm install`
2. Link project (one-time): `npx supabase login` then `npx supabase link --project-ref YOUR_PROJECT_REF`
3. `npm run db:push` (or `npx supabase db push`)
4. In Supabase Dashboard → **Settings → API** → **Exposed schemas**, add **`v2`**.
5. Copy `.env.example` → `.env` — set `SUPABASE_*`, Razorpay, optional `ADMIN_SECRET`.

**Local Supabase:** `npm run supabase:start` then `npm run db:reset`. `supabase/config.toml` lists **`v2`** under `[api].schemas`.

## Local run

```bash
npm install
npm start
```

- **`GET /api/health`**
- **Razorpay:** `GET /api/checkout/kundli/config`, checkout + verify, `POST /api/webhooks/razorpay`
- **Tracking:** `POST /api/track/lead`, `POST /api/track/checkout-event`
- **Admin:** `GET /api/admin/*` with header `X-Admin-Secret`

## Deploy

- **Static pages only:** Netlify can publish `public/` (see `netlify.toml`). Same-origin `/api/*` will **not** work unless you proxy to a Node host.
- **Full app (API + webhooks):** Render, Railway, Fly.io, or VPS with PM2 + nginx/Caddy → `npm start`, set env vars from `.env.example`.
