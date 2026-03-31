-- Kundli report delivery tracking per customer (admin-updatable from dashboard)
-- Run in Supabase SQL Editor after backup.

alter table public.customers
  add column if not exists kundli_delivery_status text not null default 'pending';

comment on column public.customers.kundli_delivery_status is
  'Admin: pending | in_progress | sent | delivered | failed | not_applicable';

-- Optional: restrict values (uncomment if you want DB-level validation)
-- alter table public.customers add constraint customers_kundli_delivery_status_check
--   check (kundli_delivery_status in ('pending','in_progress','sent','delivered','failed','not_applicable'));
