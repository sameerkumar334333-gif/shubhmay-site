-- OPTIONAL: run manually in SQL Editor only if you still have old legacy tables in **public**.
-- This does NOT create anything in public — it only drops old names if they exist.

DROP VIEW IF EXISTS public.whatsapp_leads_count CASCADE;
DROP TABLE IF EXISTS public.kundli_autowa_sends CASCADE;
DROP TABLE IF EXISTS public.kundli_orders CASCADE;
DROP TABLE IF EXISTS public.kundli_leads CASCADE;
DROP TABLE IF EXISTS public.kundli_coupons CASCADE;
DROP TABLE IF EXISTS public.consultancy_bookings CASCADE;
DROP TABLE IF EXISTS public.admin_settings CASCADE;
DROP TABLE IF EXISTS public.whatsapp_leads CASCADE;
-- Only if these were mistakenly created in public (normally they live in v2):
DROP TABLE IF EXISTS public.orders CASCADE;
DROP TABLE IF EXISTS public.abandoned_checkouts CASCADE;
DROP TABLE IF EXISTS public.leads CASCADE;
DROP TABLE IF EXISTS public.customers CASCADE;
