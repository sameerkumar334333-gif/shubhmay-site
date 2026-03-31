-- Admin panel: Advanced settings (Make URL, Interakt secret, public base) + WhatsApp marketing templates
-- Run in Supabase SQL Editor. Requires authenticated admin user (same as other admin tables).

-- Key-value settings (one row per key)
create table if not exists public.admin_settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

comment on table public.admin_settings is 'Admin UI prefs: kundli_deliver_webhook_url, interakt_endpoint_secret, interakt_public_base, etc.';

-- WhatsApp marketing template presets (Interakt template name + body variables)
create table if not exists public.wa_marketing_templates (
  id uuid primary key default gen_random_uuid(),
  label text not null default '',
  template_name text not null,
  language_code text not null default 'en',
  body_values jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists wa_marketing_templates_sort_idx on public.wa_marketing_templates (sort_order asc, created_at asc);

alter table public.admin_settings enable row level security;
alter table public.wa_marketing_templates enable row level security;

drop policy if exists admin_settings_authenticated_all on public.admin_settings;
create policy admin_settings_authenticated_all
  on public.admin_settings
  for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists wa_marketing_templates_authenticated_all on public.wa_marketing_templates;
create policy wa_marketing_templates_authenticated_all
  on public.wa_marketing_templates
  for all
  to authenticated
  using (true)
  with check (true);
