-- Run this in Supabase SQL Editor to create the consultancy_bookings table and policies.
-- Table: consultancy_bookings (for post-purchase consultation detail form)

CREATE TABLE IF NOT EXISTS consultancy_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  time_of_birth TEXT NOT NULL,
  place_of_birth TEXT NOT NULL,
  problem_description TEXT NOT NULL,
  session_type TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Optional: index for admin listing
CREATE INDEX IF NOT EXISTS idx_consultancy_bookings_created_at ON consultancy_bookings (created_at DESC);

-- RLS: allow anyone to INSERT (form submission), allow authenticated users to SELECT (admin)
ALTER TABLE consultancy_bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon insert consultancy_bookings" ON consultancy_bookings;
CREATE POLICY "Allow anon insert consultancy_bookings"
  ON consultancy_bookings FOR INSERT
  TO anon
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated read consultancy_bookings" ON consultancy_bookings;
CREATE POLICY "Allow authenticated read consultancy_bookings"
  ON consultancy_bookings FOR SELECT
  TO authenticated
  USING (true);

-- If your admin uses anon + auth, ensure admins table or role check. Otherwise use:
-- SELECT for service_role (backend) or authenticated (dashboard login).

COMMENT ON TABLE consultancy_bookings IS 'Consultation form submissions after purchase; slot sent via WhatsApp.';
