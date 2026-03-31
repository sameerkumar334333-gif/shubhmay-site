-- WhatsApp template button click tracking (Interakt webhook message_api_clicked → updates row by interakt_message_id)
-- Run in Supabase SQL Editor after kundli-autowa-sends.sql

alter table public.kundli_autowa_sends add column if not exists interakt_message_id text;
alter table public.kundli_autowa_sends add column if not exists clicked_at timestamptz;
alter table public.kundli_autowa_sends add column if not exists click_type text;
alter table public.kundli_autowa_sends add column if not exists click_button_label text;

create index if not exists kundli_autowa_sends_interakt_msg_idx
  on public.kundli_autowa_sends (interakt_message_id)
  where interakt_message_id is not null;

comment on column public.kundli_autowa_sends.interakt_message_id is 'Interakt message UUID from Send API — matched on webhook message_api_clicked';

-- Delivery pipeline (Interakt webhooks: message_api_sent / _delivered / _read / _failed)
alter table public.kundli_autowa_sends add column if not exists wa_sent_at timestamptz;
alter table public.kundli_autowa_sends add column if not exists wa_delivered_at timestamptz;
alter table public.kundli_autowa_sends add column if not exists wa_read_at timestamptz;
alter table public.kundli_autowa_sends add column if not exists wa_failed_reason text;
