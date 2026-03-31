-- =============================================================================
-- WhatsApp leads: VIEW (instant) + optional TABLE (clean list in Supabase UI)
-- Run sections in Supabase → SQL Editor (one block at a time if something fails)
-- =============================================================================
--
-- Pehle verify karo: analytics_events mein columns — id, created_at, event_type,
-- session_id, page_url, payload (jsonb). Agar id naam alag hai to neeche replace karo.
--
-- =============================================================================
-- A) VIEW — bina nayi table ke, SQL / "View" se saari rows dikhengi
-- =============================================================================

CREATE OR REPLACE VIEW public.v_whatsapp_click_leads AS
SELECT
  ae.id AS analytics_event_id,
  ae.created_at,
  ae.session_id,
  ae.page_url,
  ae.payload->>'phone' AS phone_raw,
  CASE
    WHEN length(regexp_replace(COALESCE(ae.payload->>'phone', ''), '\D', '', 'g')) >= 10
    THEN right(regexp_replace(COALESCE(ae.payload->>'phone', ''), '\D', '', 'g'), 10)
    ELSE NULL
  END AS phone_10,
  ae.payload->>'rashi' AS rashi,
  ae.payload->>'rashi_display' AS rashi_display,
  ae.payload->>'metal' AS metal,
  ae.payload->>'utm_source' AS utm_source,
  ae.payload->>'utm_medium' AS utm_medium,
  ae.payload->>'utm_campaign' AS utm_campaign,
  ae.payload AS payload_full
FROM public.analytics_events ae
WHERE ae.event_type = 'whatsapp_click';

COMMENT ON VIEW public.v_whatsapp_click_leads IS
  'Flattened whatsapp_click rows from analytics_events — browse/export from SQL Editor';

-- Table Editor: Database → Views → v_whatsapp_click_leads (Supabase UI version pe depend karta hai)
-- Ya seedha:
--   SELECT * FROM v_whatsapp_click_leads ORDER BY created_at DESC LIMIT 500;


-- =============================================================================
-- B) OPTIONAL: Dedicated table — Table Editor mein normal table jaisa dikhega
--    Naye events auto-sync (trigger) + purana data backfill
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analytics_event_id uuid NOT NULL REFERENCES public.analytics_events (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  session_id text,
  page_url text,
  phone_raw text,
  phone_10 text,
  rashi text,
  rashi_display text,
  metal text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  payload jsonb,
  inserted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT whatsapp_leads_analytics_event_id_key UNIQUE (analytics_event_id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_created_at ON public.whatsapp_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_leads_phone_10 ON public.whatsapp_leads (phone_10);

COMMENT ON TABLE public.whatsapp_leads IS
  'One row per whatsapp_click analytics event — easier than digging JSON in analytics_events';

-- ---- Trigger: naya whatsapp_click insert hote hi copy ho jaye ----

CREATE OR REPLACE FUNCTION public.tg_sync_whatsapp_lead_from_analytics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone_10 text;
  v_digits text;
BEGIN
  IF NEW.event_type IS DISTINCT FROM 'whatsapp_click' THEN
    RETURN NEW;
  END IF;

  v_digits := regexp_replace(COALESCE(NEW.payload->>'phone', ''), '\D', '', 'g');
  IF length(v_digits) >= 10 THEN
    v_phone_10 := right(v_digits, 10);
  ELSE
    v_phone_10 := NULL;
  END IF;

  INSERT INTO public.whatsapp_leads (
    analytics_event_id,
    created_at,
    session_id,
    page_url,
    phone_raw,
    phone_10,
    rashi,
    rashi_display,
    metal,
    utm_source,
    utm_medium,
    utm_campaign,
    payload
  )
  VALUES (
    NEW.id,
    NEW.created_at,
    NEW.session_id,
    NEW.page_url,
    NEW.payload->>'phone',
    v_phone_10,
    NEW.payload->>'rashi',
    NEW.payload->>'rashi_display',
    NEW.payload->>'metal',
    NEW.payload->>'utm_source',
    NEW.payload->>'utm_medium',
    NEW.payload->>'utm_campaign',
    NEW.payload
  )
  ON CONFLICT (analytics_event_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_analytics_whatsapp_lead_sync ON public.analytics_events;
CREATE TRIGGER trg_analytics_whatsapp_lead_sync
  AFTER INSERT ON public.analytics_events
  FOR EACH ROW
  EXECUTE PROCEDURE public.tg_sync_whatsapp_lead_from_analytics();

-- Error "syntax error near FUNCTION"? Try: EXECUTE PROCEDURE ... (above uses PROCEDURE for PG compatibility)

-- ---- Backfill: jo pehle se analytics_events mein hai ----

INSERT INTO public.whatsapp_leads (
  analytics_event_id,
  created_at,
  session_id,
  page_url,
  phone_raw,
  phone_10,
  rashi,
  rashi_display,
  metal,
  utm_source,
  utm_medium,
  utm_campaign,
  payload
)
SELECT
  ae.id,
  ae.created_at,
  ae.session_id,
  ae.page_url,
  ae.payload->>'phone',
  CASE
    WHEN length(regexp_replace(COALESCE(ae.payload->>'phone', ''), '\D', '', 'g')) >= 10
    THEN right(regexp_replace(COALESCE(ae.payload->>'phone', ''), '\D', '', 'g'), 10)
    ELSE NULL
  END,
  ae.payload->>'rashi',
  ae.payload->>'rashi_display',
  ae.payload->>'metal',
  ae.payload->>'utm_source',
  ae.payload->>'utm_medium',
  ae.payload->>'utm_campaign',
  ae.payload
FROM public.analytics_events ae
WHERE ae.event_type = 'whatsapp_click'
ON CONFLICT (analytics_event_id) DO NOTHING;

-- ---- RLS: admin / authenticated ko read; direct public insert band ----

ALTER TABLE public.whatsapp_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "whatsapp_leads_select_authenticated" ON public.whatsapp_leads;
CREATE POLICY "whatsapp_leads_select_authenticated"
  ON public.whatsapp_leads
  FOR SELECT
  TO authenticated
  USING (true);

-- Service role / postgres bypass RLS anyway — trigger SECURITY DEFINER inserts work.

-- Optional: anon ko mat do (privacy). Agar tumhe anon se bhi read chahiye (not recommended):
-- CREATE POLICY "whatsapp_leads_select_anon" ON public.whatsapp_leads FOR SELECT TO anon USING (true);


-- =============================================================================
-- C) Useful queries (counts + CSV-style export in SQL)
-- =============================================================================

-- Total rows in dedicated table (trigger + backfill ke baad)
-- SELECT COUNT(*) FROM public.whatsapp_leads;

-- Distinct 10-digit phones (broadcast list size)
-- SELECT COUNT(DISTINCT phone_10) FROM public.whatsapp_leads WHERE phone_10 IS NOT NULL;

-- Export-style: unique phones + wa.me link
-- SELECT DISTINCT ON (phone_10)
--   phone_10,
--   'https://wa.me/91' || phone_10 AS wa_link
-- FROM public.whatsapp_leads
-- WHERE phone_10 IS NOT NULL
-- ORDER BY phone_10, created_at DESC;
