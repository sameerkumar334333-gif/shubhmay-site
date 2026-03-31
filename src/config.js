require('dotenv').config();

function str(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

module.exports = {
  port: parseInt(str('PORT', '3000'), 10) || 3000,
  supabase: {
    url: str('SUPABASE_URL').replace(/\/$/, ''),
    serviceRoleKey: str('SUPABASE_SERVICE_ROLE_KEY'),
    anonKey: str('SUPABASE_ANON_KEY'),
    /** PostgREST schema (tables live in this schema). Expose it in Supabase Dashboard → API → Exposed schemas. */
    schema: str('SUPABASE_SCHEMA', 'v2').replace(/^"|"$/g, '').trim() || 'v2',
  },
  /** Optional: protects GET /api/admin/* */
  adminSecret: str('ADMIN_SECRET').trim(),
  /** Browser key for Maps JavaScript + Places (restrict by HTTP referrer in Google Cloud). */
  googleMapsBrowserKey: str('GOOGLE_MAPS_BROWSER_KEY').trim(),
  razorpay: {
    keyId: str('RAZORPAY_KEY_ID').trim(),
    keySecret: str('RAZORPAY_KEY_SECRET').trim(),
    webhookSecret: str('RAZORPAY_WEBHOOK_SECRET').trim(),
    kundliAmountPaise: parseInt(str('KUNDLI_REPORT_AMOUNT_PAISE', '49900'), 10) || 49900,
    currency: str('RAZORPAY_CURRENCY', 'INR'),
  },
};
