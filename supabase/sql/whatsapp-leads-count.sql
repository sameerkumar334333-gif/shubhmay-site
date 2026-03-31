-- Run in Supabase → SQL Editor (gives ground truth; admin panel uses same table)
-- Table: analytics_events, event_type = 'whatsapp_click', phone in payload JSON
--
-- BROWSE / EXPORT / ALAG TABLE:
--   Dekho `whatsapp-leads-table-and-view.sql` — VIEW + optional `whatsapp_leads` table + trigger.

-- 1) Total WhatsApp lead events (every click = one row; same user can appear multiple times)
SELECT COUNT(*)::bigint AS total_whatsapp_click_events
FROM analytics_events
WHERE event_type = 'whatsapp_click';

-- 2) Events that have a non-empty phone in payload
SELECT COUNT(*)::bigint AS events_with_phone_field
FROM analytics_events
WHERE event_type = 'whatsapp_click'
  AND COALESCE(payload->>'phone', '') <> '';

-- 3) DISTINCT raw phone strings as stored (may include formatting differences)
SELECT COUNT(DISTINCT payload->>'phone')::bigint AS distinct_phone_strings
FROM analytics_events
WHERE event_type = 'whatsapp_click'
  AND COALESCE(payload->>'phone', '') <> '';

-- 4) DISTINCT 10-digit Indian numbers (digits only; strips spaces/dashes; takes last 10 if 11 digits start with 91)
SELECT COUNT(DISTINCT
  CASE
    WHEN length(regexp_replace(COALESCE(payload->>'phone', ''), '\D', '', 'g')) >= 10 THEN
      right(regexp_replace(COALESCE(payload->>'phone', ''), '\D', '', 'g'), 10)
    ELSE NULL
  END
)::bigint AS distinct_10_digit_phones
FROM analytics_events
WHERE event_type = 'whatsapp_click';

-- 5) Optional: last 30 days (uncomment and adjust interval)
-- SELECT COUNT(*)::bigint AS total_last_30d
-- FROM analytics_events
-- WHERE event_type = 'whatsapp_click'
--   AND created_at >= (now() - interval '30 days');
