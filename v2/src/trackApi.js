const config = require('./config');
const { supabaseRest } = require('./supabaseRest');

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function handleTrackOptions(_req, res) {
  cors(res);
  res.status(204).end();
}

function str(v, max) {
  if (v == null || v === '') return null;
  return String(v).slice(0, max);
}

/** Prefer new value; keep existing first-touch attribution when client sends empty. */
function firstTouch(strNew, strExisting, max) {
  const n = str(strNew, max);
  if (n) return n;
  const e = str(strExisting, max);
  return e || null;
}

async function fetchLeadForMerge(baseUrl, key, leadId) {
  const u = `${baseUrl}/rest/v1/leads?id=eq.${encodeURIComponent(leadId)}&select=email,name,phone,referrer,document_referrer,utm_source,utm_medium,utm_campaign,utm_content,utm_term&limit=1`;
  const r = await supabaseRest('GET', u, key);
  if (r.code < 200 || r.code >= 300) return null;
  try {
    const rows = JSON.parse(r.body);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

async function handleTrackLead(req, res) {
  cors(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) {
    res.status(503).json({ ok: false, error: 'Tracking unavailable (Supabase not configured)' });
    return;
  }

  const b = req.body || {};
  const sessionId = String(b.session_id || '').trim();
  if (!sessionId) {
    res.status(400).json({ ok: false, error: 'session_id required' });
    return;
  }

  const baseUrl = url;
  const key = serviceRoleKey;
  const now = new Date().toISOString();

  const find = `${baseUrl}/rest/v1/leads?select=id&session_id=eq.${encodeURIComponent(sessionId)}&limit=1`;
  const fr = await supabaseRest('GET', find, key);
  let leadId = null;
  if (fr.code >= 200 && fr.code < 300) {
    try {
      const rows = JSON.parse(fr.body);
      if (Array.isArray(rows) && rows[0]?.id) leadId = String(rows[0].id);
    } catch {
      /* ignore */
    }
  }

  const existing = leadId ? await fetchLeadForMerge(baseUrl, key, leadId) : null;

  const emailNew = b.email ? String(b.email).trim().toLowerCase() : null;
  const phoneNew = b.phone ? String(b.phone).replace(/\s/g, '').slice(0, 20) : null;
  const nameNew = str(b.name, 500);

  const patch = {
    email: emailNew || (existing && existing.email) || null,
    name: nameNew || (existing && str(existing.name, 500)) || null,
    phone: phoneNew || (existing && existing.phone ? String(existing.phone).replace(/\s/g, '').slice(0, 20) : null) || null,
    source_page: str(b.source_page, 500),
    landing_path: str(b.landing_path, 1000),
    referrer: firstTouch(b.referrer, existing && existing.referrer, 2000),
    document_referrer: firstTouch(b.document_referrer, existing && existing.document_referrer, 2000),
    utm_source: firstTouch(b.utm_source, existing && existing.utm_source, 128),
    utm_medium: firstTouch(b.utm_medium, existing && existing.utm_medium, 128),
    utm_campaign: firstTouch(b.utm_campaign, existing && existing.utm_campaign, 256),
    utm_content: firstTouch(b.utm_content, existing && existing.utm_content, 256),
    utm_term: firstTouch(b.utm_term, existing && existing.utm_term, 256),
    user_agent: str(b.user_agent, 500),
    client_language: str(b.client_language, 64),
    screen_width: Number.isFinite(Number(b.screen_width)) ? Number(b.screen_width) : null,
    screen_height: Number.isFinite(Number(b.screen_height)) ? Number(b.screen_height) : null,
    last_seen_at: now,
  };

  if (leadId) {
    await supabaseRest(
      'PATCH',
      `${baseUrl}/rest/v1/leads?id=eq.${encodeURIComponent(leadId)}`,
      key,
      JSON.stringify(patch)
    );
  }

  if (!leadId) {
    const insert = {
      ...patch,
      session_id: sessionId,
      first_seen_at: now,
    };
    const ins = await supabaseRest('POST', `${baseUrl}/rest/v1/leads`, key, JSON.stringify(insert));
    if (ins.code < 200 || ins.code >= 300) {
      res.status(502).json({ ok: false, error: (ins.body || '').slice(0, 300) });
      return;
    }
    const fr2 = await supabaseRest('GET', find, key);
    if (fr2.code >= 200 && fr2.code < 300) {
      try {
        const rows = JSON.parse(fr2.body);
        if (Array.isArray(rows) && rows[0]?.id) leadId = String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  }

  // Log event into v2.lead_events (lead profile timeline)
  const evMeta = {
    email: patch.email,
    name: patch.name,
    source_page: patch.source_page,
    landing_path: patch.landing_path,
    referrer: patch.referrer,
    utm_source: patch.utm_source,
    utm_medium: patch.utm_medium,
    utm_campaign: patch.utm_campaign,
    user_agent: patch.user_agent,
  };
  await supabaseRest(
    'POST',
    `${baseUrl}/rest/v1/lead_events`,
    key,
    JSON.stringify({
      lead_id: leadId,
      session_id: sessionId,
      event_type: 'lead',
      event_name: leadId ? 'lead_upsert' : 'lead_created',
      path: patch.landing_path,
      referrer: patch.referrer,
      document_referrer: patch.document_referrer,
      utm_source: patch.utm_source,
      utm_medium: patch.utm_medium,
      utm_campaign: patch.utm_campaign,
      utm_content: patch.utm_content,
      utm_term: patch.utm_term,
      meta: evMeta,
    })
  );

  res.json({ ok: true, leadId });
}

async function handleTrackLeadEvent(req, res) {
  cors(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) {
    res.status(503).json({ ok: false, error: 'Tracking unavailable (Supabase not configured)' });
    return;
  }

  const b = req.body || {};
  const sessionId = String(b.session_id || '').trim();
  if (!sessionId) {
    res.status(400).json({ ok: false, error: 'session_id required' });
    return;
  }

  const baseUrl = url;
  const key = serviceRoleKey;
  const eventType = str(b.event_type, 64) || 'activity';
  const eventName = str(b.event_name, 128) || 'event';
  const meta = b.meta && typeof b.meta === 'object' && !Array.isArray(b.meta) ? b.meta : {};

  const find = `${baseUrl}/rest/v1/leads?select=id&session_id=eq.${encodeURIComponent(sessionId)}&limit=1`;
  const fr = await supabaseRest('GET', find, key);
  let leadId = null;
  if (fr.code >= 200 && fr.code < 300) {
    try {
      const rows = JSON.parse(fr.body);
      if (Array.isArray(rows) && rows[0]?.id) leadId = String(rows[0].id);
    } catch {
      /* ignore */
    }
  }

  const row = {
    lead_id: leadId,
    session_id: sessionId,
    event_type: eventType,
    event_name: eventName,
    stage: str(b.stage, 64),
    path: str(b.path, 1000),
    referrer: str(b.referrer, 2000),
    document_referrer: str(b.document_referrer, 2000),
    utm_source: str(b.utm_source, 128),
    utm_medium: str(b.utm_medium, 128),
    utm_campaign: str(b.utm_campaign, 256),
    utm_content: str(b.utm_content, 256),
    utm_term: str(b.utm_term, 256),
    meta,
  };

  const ins = await supabaseRest('POST', `${baseUrl}/rest/v1/lead_events`, key, JSON.stringify(row));
  if (ins.code < 200 || ins.code >= 300) {
    res.status(502).json({ ok: false, error: (ins.body || '').slice(0, 300) });
    return;
  }
  res.json({ ok: true });
}

async function handleCheckoutEvent(req, res) {
  cors(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) {
    res.status(503).json({ ok: false, error: 'Tracking unavailable (Supabase not configured)' });
    return;
  }

  const b = req.body || {};
  const checkoutSessionId = String(b.checkout_session_id || '').trim();
  if (!checkoutSessionId) {
    res.status(400).json({ ok: false, error: 'checkout_session_id required' });
    return;
  }

  const baseUrl = url;
  const key = serviceRoleKey;
  const now = new Date().toISOString();
  const stage = str(b.stage, 64) || 'page_view';

  const find = `${baseUrl}/rest/v1/abandoned_checkouts?select=id&checkout_session_id=eq.${encodeURIComponent(checkoutSessionId)}&limit=1`;
  const fr = await supabaseRest('GET', find, key);
  let rowId = null;
  if (fr.code >= 200 && fr.code < 300) {
    try {
      const rows = JSON.parse(fr.body);
      if (Array.isArray(rows) && rows[0]?.id) rowId = String(rows[0].id);
    } catch {
      /* ignore */
    }
  }

  const rawLead = b.lead_id ? String(b.lead_id).trim() : '';
  const leadUuid =
    rawLead && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawLead)
      ? rawLead
      : null;

  const patch = {
    lead_id: leadUuid,
    email: b.email ? String(b.email).trim().toLowerCase() : null,
    name: str(b.name, 500),
    phone: b.phone ? String(b.phone).replace(/\s/g, '').slice(0, 20) : null,
    product_slug: str(b.product_slug, 128) || 'premium_kundli_report',
    stage,
    razorpay_order_id: b.razorpay_order_id ? String(b.razorpay_order_id).trim() : null,
    amount_paise: Number.isFinite(Number(b.amount_paise)) ? Math.round(Number(b.amount_paise)) : null,
    currency: str(b.currency, 8) || 'INR',
    utm_source: str(b.utm_source, 128),
    utm_medium: str(b.utm_medium, 128),
    utm_campaign: str(b.utm_campaign, 256),
    utm_content: str(b.utm_content, 256),
    utm_term: str(b.utm_term, 256),
    referrer: str(b.referrer, 2000),
    landing_path: str(b.landing_path, 1000),
    last_event_at: now,
  };

  if (stage === 'dismissed' || stage === 'payment_dismissed') {
    patch.abandoned_at = now;
  }

  if (rowId) {
    await supabaseRest(
      'PATCH',
      `${baseUrl}/rest/v1/abandoned_checkouts?id=eq.${encodeURIComponent(rowId)}`,
      key,
      JSON.stringify(patch)
    );
  }

  if (!rowId) {
    const insert = {
      ...patch,
      checkout_session_id: checkoutSessionId,
    };
    const ins = await supabaseRest(
      'POST',
      `${baseUrl}/rest/v1/abandoned_checkouts`,
      key,
      JSON.stringify(insert)
    );
    if (ins.code < 200 || ins.code >= 300) {
      res.status(502).json({ ok: false, error: (ins.body || '').slice(0, 300) });
      return;
    }
    const fr2 = await supabaseRest('GET', find, key);
    if (fr2.code >= 200 && fr2.code < 300) {
      try {
        const rows = JSON.parse(fr2.body);
        if (Array.isArray(rows) && rows[0]?.id) rowId = String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  }

  // Log checkout event into v2.lead_events
  const evMeta = {
    email: patch.email,
    name: patch.name,
    product_slug: patch.product_slug,
    razorpay_order_id: patch.razorpay_order_id,
    amount_paise: patch.amount_paise,
    currency: patch.currency,
  };
  await supabaseRest(
    'POST',
    `${baseUrl}/rest/v1/lead_events`,
    key,
    JSON.stringify({
      lead_id: leadUuid,
      session_id: checkoutSessionId,
      event_type: 'checkout',
      event_name: stage,
      stage,
      path: patch.landing_path,
      referrer: patch.referrer,
      document_referrer: null,
      utm_source: patch.utm_source,
      utm_medium: patch.utm_medium,
      utm_campaign: patch.utm_campaign,
      utm_content: patch.utm_content,
      utm_term: patch.utm_term,
      meta: evMeta,
    })
  );

  res.json({ ok: true, id: rowId });
}

module.exports = {
  handleTrackOptions,
  handleTrackLead,
  handleTrackLeadEvent,
  handleCheckoutEvent,
};
