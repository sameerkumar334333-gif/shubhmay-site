-- Supabase schema for ShubhMay Kundli checkout

-- 1) Customers table
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text,
  email text,
  phone text,
  whatsapp_opt_in boolean default false,
  notes text,
  kundli_delivery_status text not null default 'pending', -- see also customers-kundli-delivery-status.sql if adding to existing DB
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists customers_email_key on public.customers (lower(email));
create index if not exists customers_phone_idx on public.customers (phone);

-- 2) Leads table (checkout form submissions before payment)
create table if not exists public.kundli_leads (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete set null,
  name text,
  email text,
  phone text,
  dob date,
  tob time,
  birth_place text,
  language text,
  coupon text,
  source_page text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  converted_to_order boolean default false,
  whatsapp_opt_in boolean default false,
  created_at timestamptz not null default now()
);

create index if not exists kundli_leads_customer_id_idx on public.kundli_leads (customer_id);
create index if not exists kundli_leads_created_at_idx on public.kundli_leads (created_at);

create table if not exists public.kundli_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete set null,
  lead_id uuid references public.kundli_leads (id) on delete set null,
  instamojo_payment_id text,
  amount numeric(10,2) not null default 0,
  currency text default 'INR',
  payment_status text not null default 'paid', -- pending / paid / failed / refunded
  order_status text not null default 'new',    -- new / in_progress / completed / delivered / on_hold
  dob date,
  tob time,
  birth_place text,
  language text,
  coupon text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kundli_orders_customer_id_idx on public.kundli_orders (customer_id);
create index if not exists kundli_orders_created_at_idx on public.kundli_orders (created_at);
create index if not exists kundli_orders_payment_status_idx on public.kundli_orders (payment_status);

-- 4) Coupons master table (managed from admin)
create table if not exists public.kundli_coupons (
  code text primary key,
  description text,
  discount_type text default 'flat', -- flat / percent
  discount_value numeric(10,2) not null default 0,
  active boolean not null default true,
  max_uses integer,
  used_count integer not null default 0,
  valid_from timestamptz,
  valid_to timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists kundli_coupons_active_idx on public.kundli_coupons (active);

-- 5) Basic RLS (enable and allow public inserts, admin reads/updates)
alter table public.customers enable row level security;
alter table public.kundli_leads enable row level security;
alter table public.kundli_orders enable row level security;
alter table public.kundli_coupons enable row level security;

-- Public site (anon) can insert customers, leads, orders
-- DROP first so this file is safe to re-run (policies already exist otherwise → 42710)
drop policy if exists customers_insert_anon on public.customers;
create policy customers_insert_anon
  on public.customers
  for insert
  to anon
  with check (true);

drop policy if exists kundli_leads_insert_anon on public.kundli_leads;
create policy kundli_leads_insert_anon
  on public.kundli_leads
  for insert
  to anon
  with check (true);

drop policy if exists kundli_orders_insert_anon on public.kundli_orders;
create policy kundli_orders_insert_anon
  on public.kundli_orders
  for insert
  to anon
  with check (true);

-- Admin (authenticated) full access
drop policy if exists customers_admin_all on public.customers;
create policy customers_admin_all
  on public.customers
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists kundli_leads_admin_all on public.kundli_leads;
create policy kundli_leads_admin_all
  on public.kundli_leads
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists kundli_orders_admin_all on public.kundli_orders;
create policy kundli_orders_admin_all
  on public.kundli_orders
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists kundli_coupons_admin_all on public.kundli_coupons;
create policy kundli_coupons_admin_all
  on public.kundli_coupons
  for all
  to authenticated
  using (true)
  with check (true);

-- Public (anon) can read active coupons to validate codes on checkout
drop policy if exists kundli_coupons_read_anon on public.kundli_coupons;
create policy kundli_coupons_read_anon
  on public.kundli_coupons
  for select
  to anon
  using (active);

