-- Kundli WhatsApp automation send log (admin dashboard — who received template)
-- Run in Supabase SQL Editor. Same RLS as wa_marketing_templates (authenticated admin).

create table if not exists public.kundli_autowa_sends (
  id uuid primary key default gen_random_uuid(),
  analytics_event_id uuid,
  phone text not null,
  name text,
  template_name text not null default '',
  template_label text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists kundli_autowa_sends_created_idx on public.kundli_autowa_sends (created_at desc);
create index if not exists kundli_autowa_sends_event_idx on public.kundli_autowa_sends (analytics_event_id);

comment on table public.kundli_autowa_sends is 'Interakt auto-WA sends from admin kundli submissions automation';

alter table public.kundli_autowa_sends enable row level security;

drop policy if exists kundli_autowa_sends_authenticated_all on public.kundli_autowa_sends;
create policy kundli_autowa_sends_authenticated_all
  on public.kundli_autowa_sends
  for all
  to authenticated
  using (true)
  with check (true);
