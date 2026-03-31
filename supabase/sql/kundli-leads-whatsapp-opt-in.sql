-- Add WhatsApp opt-in to kundli_leads (run once on existing Supabase projects)
alter table public.kundli_leads
  add column if not exists whatsapp_opt_in boolean default false;
