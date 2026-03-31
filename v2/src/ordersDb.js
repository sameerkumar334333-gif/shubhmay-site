const config = require('./config');
const { supabaseRest } = require('./supabaseRest');

const RZ_API = 'https://api.razorpay.com/v1';

function supabaseConfigured() {
  const { url, serviceRoleKey } = config.supabase;
  return Boolean(url && serviceRoleKey);
}

async function fetchRazorpayOrder(orderId) {
  const { keyId, keySecret } = config.razorpay;
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch(`${RZ_API}/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data.error && (data.error.description || data.error.reason)) ||
      data.message ||
      `Razorpay order HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function normalizeNotes(notes) {
  if (!notes || typeof notes !== 'object') return {};
  return notes;
}

function parseDob(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return null;
}

function parseTob(s) {
  const t = String(s || '').trim();
  if (!t) return null;
  if (/^\d{2}:\d{2}$/.test(t)) return `${t}:00`;
  if (/^\d{2}:\d{2}:\d{2}$/.test(t)) return t;
  return null;
}

async function ensureCustomer(baseUrl, key, name, emailLower, phone) {
  const u = `${baseUrl}/rest/v1/customers?select=id&email=eq.${encodeURIComponent(emailLower)}&limit=1`;
  const r = await supabaseRest('GET', u, key);
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      if (Array.isArray(rows) && rows[0]?.id) return String(rows[0].id);
    } catch {
      /* ignore */
    }
  }
  const insert = {
    name: name ? String(name).slice(0, 500) : null,
    email: emailLower,
    phone: phone ? String(phone).slice(0, 32) : null,
  };
  const ins = await supabaseRest(
    'POST',
    `${baseUrl}/rest/v1/customers`,
    key,
    JSON.stringify(insert)
  );
  if (ins.code >= 200 && ins.code < 300) {
    const u2 = `${baseUrl}/rest/v1/customers?select=id&email=eq.${encodeURIComponent(emailLower)}&limit=1`;
    const r2 = await supabaseRest('GET', u2, key);
    if (r2.code >= 200 && r2.code < 300) {
      try {
        const rows = JSON.parse(r2.body);
        if (Array.isArray(rows) && rows[0]?.id) return String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  } else {
    const r3 = await supabaseRest('GET', u, key);
    if (r3.code >= 200 && r3.code < 300) {
      try {
        const rows = JSON.parse(r3.body);
        if (Array.isArray(rows) && rows[0]?.id) return String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

async function bumpCustomerSpend(baseUrl, key, customerId, amountPaise) {
  const u = `${baseUrl}/rest/v1/customers?id=eq.${encodeURIComponent(customerId)}&select=total_spent_paise,first_paid_at,is_paying_customer`;
  const r = await supabaseRest('GET', u, key);
  let prev = 0;
  let firstPaid = null;
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      if (Array.isArray(rows) && rows[0]) {
        prev = Number(rows[0].total_spent_paise) || 0;
        firstPaid = rows[0].first_paid_at;
      }
    } catch {
      /* ignore */
    }
  }
  const patch = {
    is_paying_customer: true,
    first_paid_at: firstPaid || new Date().toISOString(),
    total_spent_paise: prev + amountPaise,
  };
  await supabaseRest(
    'PATCH',
    `${baseUrl}/rest/v1/customers?id=eq.${encodeURIComponent(customerId)}`,
    key,
    JSON.stringify(patch)
  );
}

async function getOrderUuidByRazorpayId(baseUrl, key, razorpayOrderId) {
  const u = `${baseUrl}/rest/v1/orders?select=id&razorpay_order_id=eq.${encodeURIComponent(razorpayOrderId)}&limit=1`;
  const r = await supabaseRest('GET', u, key);
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      if (Array.isArray(rows) && rows[0]?.id) return String(rows[0].id);
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function linkLeadAndAbandon(baseUrl, key, orderUuid, notes) {
  const leadId = String(notes.lead_id || '').trim();
  const checkoutSessionId = String(notes.checkout_session_id || '').trim();

  if (leadId) {
    await supabaseRest(
      'PATCH',
      `${baseUrl}/rest/v1/leads?id=eq.${encodeURIComponent(leadId)}`,
      key,
      JSON.stringify({
        converted_order_id: orderUuid,
        lead_status: 'converted',
        last_seen_at: new Date().toISOString(),
      })
    );
  }

  if (checkoutSessionId) {
    const find = `${baseUrl}/rest/v1/abandoned_checkouts?select=id&checkout_session_id=eq.${encodeURIComponent(checkoutSessionId)}&limit=1`;
    const fr = await supabaseRest('GET', find, key);
    let abandonId = null;
    if (fr.code >= 200 && fr.code < 300) {
      try {
        const rows = JSON.parse(fr.body);
        if (Array.isArray(rows) && rows[0]?.id) abandonId = String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
    if (abandonId) {
      await supabaseRest(
        'PATCH',
        `${baseUrl}/rest/v1/abandoned_checkouts?id=eq.${encodeURIComponent(abandonId)}`,
        key,
        JSON.stringify({
          stage: 'converted',
          converted_order_id: orderUuid,
          converted_at: new Date().toISOString(),
          last_event_at: new Date().toISOString(),
        })
      );
    }
  }
}

/**
 * Persist paid order after verify or Razorpay webhook.
 */
async function upsertPaidOrder(razorpayOrderId, razorpayPaymentId) {
  if (!supabaseConfigured()) {
    return { ok: false, skipped: true, error: 'Supabase not configured' };
  }
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;

  let order;
  try {
    order = await fetchRazorpayOrder(razorpayOrderId);
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Failed to fetch Razorpay order',
    };
  }

  const notes = normalizeNotes(order.notes);
  const emailRaw = String(notes.customer_email || '').trim().toLowerCase();
  if (!emailRaw) {
    return { ok: false, error: 'Order notes missing customer_email' };
  }

  const existedBefore = await getOrderUuidByRazorpayId(baseUrl, key, razorpayOrderId);

  const name = String(notes.customer_name || '').trim();
  const phone = String(notes.customer_phone || '').replace(/\s/g, '');
  const amountPaise = Math.round(Number(order.amount)) || 0;
  const currency = String(order.currency || 'INR').slice(0, 8);
  const leadIdStr = String(notes.lead_id || '').trim();
  const checkoutSessionStr = String(notes.checkout_session_id || '').trim();

  const customerId = await ensureCustomer(baseUrl, key, name, emailRaw, phone);

  let abandonedCheckoutId = null;
  if (checkoutSessionStr) {
    const aq = `${baseUrl}/rest/v1/abandoned_checkouts?select=id&checkout_session_id=eq.${encodeURIComponent(checkoutSessionStr)}&limit=1`;
    const ar = await supabaseRest('GET', aq, key);
    if (ar.code >= 200 && ar.code < 300) {
      try {
        const rows = JSON.parse(ar.body);
        if (Array.isArray(rows) && rows[0]?.id) abandonedCheckoutId = String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  }

  let leadUuid = null;
  const uuidOk = (s) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      String(s || '')
    );
  if (leadIdStr && uuidOk(leadIdStr)) {
    const lq = `${baseUrl}/rest/v1/leads?select=id&id=eq.${encodeURIComponent(leadIdStr)}&limit=1`;
    const lr = await supabaseRest('GET', lq, key);
    if (lr.code >= 200 && lr.code < 300) {
      try {
        const rows = JSON.parse(lr.body);
        if (Array.isArray(rows) && rows[0]?.id) leadUuid = String(rows[0].id);
      } catch {
        /* ignore */
      }
    }
  }

  const row = {
    customer_id: customerId,
    lead_id: leadUuid,
    abandoned_checkout_id: abandonedCheckoutId,
    product_slug: String(notes.product || 'premium_kundli_report').slice(0, 128),
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
    receipt: order.receipt ? String(order.receipt).slice(0, 128) : null,
    amount_paise: amountPaise,
    currency,
    payment_status: 'paid',
    order_status: 'new',
    dob: parseDob(notes.dob),
    tob: parseTob(notes.tob),
    birth_place: notes.birth_place ? String(notes.birth_place).slice(0, 500) : null,
    language: notes.language ? String(notes.language).slice(0, 64) : null,
    coupon: notes.coupon ? String(notes.coupon).slice(0, 128) : null,
    razorpay_notes: notes,
    paid_at: new Date().toISOString(),
  };

  const upsertUrl = `${baseUrl}/rest/v1/orders?on_conflict=razorpay_order_id`;
  const prefer = 'resolution=merge-duplicates,return=minimal';
  const up = await supabaseRest('POST', upsertUrl, key, JSON.stringify(row), prefer);

  if (up.code < 200 || up.code >= 300) {
    return {
      ok: false,
      error: up.body ? up.body.slice(0, 500) : `HTTP ${up.code}`,
    };
  }

  const orderUuid = await getOrderUuidByRazorpayId(baseUrl, key, razorpayOrderId);
  if (orderUuid) {
    await linkLeadAndAbandon(baseUrl, key, orderUuid, notes);
  }

  if (customerId && !existedBefore) {
    await bumpCustomerSpend(baseUrl, key, customerId, amountPaise);
  }

  return { ok: true };
}

function parseContentRangeTotal(contentRange) {
  if (!contentRange || typeof contentRange !== 'string') return null;
  const m = /\/(\d+)$/.exec(contentRange.trim());
  return m ? parseInt(m[1], 10) : null;
}

function pageFromQuery(q) {
  const page = Math.max(1, parseInt(String(q.page || '1'), 10) || 1);
  const perPage = Math.min(Math.max(parseInt(String(q.per_page || '10'), 10) || 10, 1), 100);
  const offset = (page - 1) * perPage;
  return { page, perPage, offset, range: `${offset}-${offset + perPage - 1}` };
}

const TZ_IST = 'Asia/Kolkata';

function trimStr(v) {
  return String(v || '').trim();
}

/** Today 00:00–24:00 in Asia/Kolkata (IST). */
function isoDayBoundsIST() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ_IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  const start = new Date(`${y}-${m}-${d}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 86400000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

function isoYesterdayBoundsIST() {
  const { startIso } = isoDayBoundsIST();
  const end = new Date(startIso);
  const start = new Date(end.getTime() - 86400000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/** Rolling N calendar days in IST ending at start of tomorrow IST (includes today when N>=1). */
function isoLastNDaysRollingIST(n) {
  const days = Math.max(1, Math.min(366, parseInt(String(n), 10) || 1));
  const { startIso, endIso } = isoDayBoundsIST();
  const dayStart = new Date(startIso);
  const windowStart = new Date(dayStart.getTime() - (days - 1) * 86400000);
  return { startIso: windowStart.toISOString(), endIso: endIso };
}

/**
 * @param {Record<string, unknown>} q
 * @returns {{ startIso: string, endIso: string, label: string }}
 */
function resolveAnalyticsWindow(q) {
  const from = trimStr(q && q.date_from);
  const to = trimStr(q && q.date_to);
  if (from && to) {
    const a = new Date(from);
    const b = new Date(to);
    if (!Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && a < b) {
      return { startIso: from, endIso: to, label: 'custom' };
    }
  }
  const preset = trimStr(q && q.preset).toLowerCase();
  if (preset === 'yesterday') {
    const y = isoYesterdayBoundsIST();
    return { ...y, label: 'yesterday' };
  }
  if (preset === 'last3') {
    const r = isoLastNDaysRollingIST(3);
    return { ...r, label: 'last3' };
  }
  if (preset === 'last7') {
    const r = isoLastNDaysRollingIST(7);
    return { ...r, label: 'last7' };
  }
  if (preset === 'last30') {
    const r = isoLastNDaysRollingIST(30);
    return { ...r, label: 'last30' };
  }
  const t = isoDayBoundsIST();
  return { ...t, label: 'today' };
}

function getAdminAnalyticsWindow(q) {
  const w = resolveAnalyticsWindow(q || {});
  return {
    ok: true,
    timezone: TZ_IST,
    preset: w.label,
    startIso: w.startIso,
    endIso: w.endIso,
  };
}

const ORDERS_SELECT = [
  'id',
  'customer_id',
  'lead_id',
  'abandoned_checkout_id',
  'product_slug',
  'razorpay_order_id',
  'razorpay_payment_id',
  'receipt',
  'amount_paise',
  'currency',
  'payment_status',
  'order_status',
  'dob',
  'tob',
  'birth_place',
  'language',
  'coupon',
  'paid_at',
  'created_at',
  'updated_at',
  'razorpay_notes',
  'customers(name,email,phone,is_paying_customer,first_paid_at,total_spent_paise,created_at)',
  'leads!orders_lead_id_fkey(session_id,utm_source,utm_medium,utm_campaign,landing_path,referrer,source_page,lead_status,first_seen_at,last_seen_at)',
  'abandoned_checkouts!orders_abandoned_checkout_id_fkey(checkout_session_id,stage,abandoned_at,last_event_at,utm_source,utm_medium,utm_campaign)',
].join(',');

function buildOrdersFilterQS(q) {
  const parts = [];
  const s = (v) => String(v || '').trim();
  if (s(q.order_status)) parts.push(`order_status=eq.${encodeURIComponent(s(q.order_status))}`);
  if (s(q.payment_status)) parts.push(`payment_status=eq.${encodeURIComponent(s(q.payment_status))}`);
  if (s(q.product_slug)) parts.push(`product_slug=eq.${encodeURIComponent(s(q.product_slug))}`);
  const acq = s(q.acquisition).toLowerCase();
  if (acq === 'direct') parts.push('lead_id=is.null');
  if (acq === 'lead') parts.push('lead_id=not.is.null');
  if (s(q.date_from) && s(q.date_to)) {
    parts.push(
      `and=(paid_at.gte.${encodeURIComponent(s(q.date_from))},paid_at.lte.${encodeURIComponent(s(q.date_to))})`
    );
  } else if (s(q.date_from)) {
    parts.push(`paid_at=gte.${encodeURIComponent(s(q.date_from))}`);
  } else if (s(q.date_to)) {
    parts.push(`paid_at=lte.${encodeURIComponent(s(q.date_to))}`);
  }
  if (s(q.search)) {
    const x = encodeURIComponent(s(q.search));
    parts.push(
      `or=(razorpay_order_id.ilike.*${x}*,razorpay_payment_id.ilike.*${x}*,receipt.ilike.*${x}*)`
    );
  }
  return parts.length ? `&${parts.join('&')}` : '';
}

async function listOrders(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const pg = pageFromQuery(q || {});
  const filterQS = buildOrdersFilterQS(q || {});
  const url = `${baseUrl}/rest/v1/orders?select=${encodeURIComponent(ORDERS_SELECT)}&order=created_at.desc${filterQS}`;
  const r = await supabaseRest('GET', url, key, null, null, { range: pg.range, countExact: true });
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      return {
        ok: true,
        rows: Array.isArray(rows) ? rows : [],
        total: parseContentRangeTotal(r.contentRange),
        page: pg.page,
        perPage: pg.perPage,
      };
    } catch {
      return { ok: false, error: 'Invalid JSON from Supabase' };
    }
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

function buildCustomersFilterQS(q) {
  const parts = [];
  const s = (v) => String(v || '').trim();
  const paying = s(q.paying);
  if (paying === '1' || paying === 'true' || paying === 'yes') {
    parts.push('is_paying_customer=eq.true');
  } else if (paying === '0' || paying === 'false' || paying === 'no') {
    parts.push('is_paying_customer=eq.false');
  }
  if (s(q.search)) {
    const x = encodeURIComponent(s(q.search));
    parts.push(`or=(email.ilike.*${x}*,name.ilike.*${x}*,phone.ilike.*${x}*)`);
  }
  if (s(q.date_from) && s(q.date_to)) {
    parts.push(
      `and=(created_at.gte.${encodeURIComponent(s(q.date_from))},created_at.lte.${encodeURIComponent(s(q.date_to))})`
    );
  } else if (s(q.date_from)) parts.push(`created_at=gte.${encodeURIComponent(s(q.date_from))}`);
  else if (s(q.date_to)) parts.push(`created_at=lte.${encodeURIComponent(s(q.date_to))}`);
  return parts.length ? `&${parts.join('&')}` : '';
}

async function listCustomers(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const pg = pageFromQuery(q || {});
  const filterQS = buildCustomersFilterQS(q || {});
  const sel =
    'id,email,name,phone,is_paying_customer,first_paid_at,total_spent_paise,notes,meta,created_at,updated_at';
  const url = `${baseUrl}/rest/v1/customers?select=${encodeURIComponent(sel)}&order=created_at.desc${filterQS}`;
  const r = await supabaseRest('GET', url, key, null, null, { range: pg.range, countExact: true });
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      return {
        ok: true,
        rows: Array.isArray(rows) ? rows : [],
        total: parseContentRangeTotal(r.contentRange),
        page: pg.page,
        perPage: pg.perPage,
      };
    } catch {
      return { ok: false, error: 'Invalid JSON from Supabase' };
    }
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

const LEADS_SELECT = [
  'id',
  'session_id',
  'email',
  'name',
  'phone',
  'source_page',
  'landing_path',
  'referrer',
  'document_referrer',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'user_agent',
  'client_language',
  'screen_width',
  'screen_height',
  'lead_status',
  'converted_order_id',
  'first_seen_at',
  'last_seen_at',
  'meta',
  'created_at',
  'updated_at',
  'lead_events(id,session_id,event_type,event_name,stage,path,referrer,document_referrer,utm_source,utm_medium,utm_campaign,utm_content,utm_term,meta,created_at)',
  'orders!orders_lead_id_fkey(id,product_slug,amount_paise,currency,payment_status,order_status,paid_at,created_at,razorpay_order_id,razorpay_payment_id,receipt,coupon)',
  'abandoned_checkouts!abandoned_checkouts_lead_id_fkey(id,checkout_session_id,stage,product_slug,amount_paise,currency,last_event_at,abandoned_at,converted_order_id,converted_at,razorpay_order_id,referrer,landing_path)',
  'consultancy_bookings!consultancy_bookings_lead_id_fkey(id,plan_code,plan_name,duration_minutes,amount_paise,currency,status,payment_status,slot_start,slot_end,razorpay_order_id,created_at)',
].join(',');

function buildLeadsFilterQS(q) {
  const parts = [];
  const s = (v) => String(v || '').trim();
  if (s(q.utm_source)) parts.push(`utm_source=eq.${encodeURIComponent(s(q.utm_source))}`);
  if (s(q.utm_medium)) parts.push(`utm_medium=eq.${encodeURIComponent(s(q.utm_medium))}`);
  if (s(q.utm_campaign)) parts.push(`utm_campaign=ilike.*${encodeURIComponent(s(q.utm_campaign))}*`);
  if (s(q.lead_status)) parts.push(`lead_status=eq.${encodeURIComponent(s(q.lead_status))}`);
  const conv = s(q.converted).toLowerCase();
  if (conv === 'yes' || conv === '1' || conv === 'true') {
    parts.push('converted_order_id=not.is.null');
  } else if (conv === 'no' || conv === '0' || conv === 'false') {
    parts.push('converted_order_id=is.null');
  }
  if (s(q.search)) {
    const x = encodeURIComponent(s(q.search));
    parts.push(`or=(email.ilike.*${x}*,session_id.ilike.*${x}*,phone.ilike.*${x}*,name.ilike.*${x}*)`);
  }
  const df = s(q.date_from);
  const dt = s(q.date_to);
  const field = s(q.date_field) === 'created' ? 'created_at' : s(q.date_field) === 'first_seen' ? 'first_seen_at' : 'last_seen_at';
  if (df && dt) {
    parts.push(`and=(${field}.gte.${encodeURIComponent(df)},${field}.lte.${encodeURIComponent(dt)})`);
  } else if (df) parts.push(`${field}=gte.${encodeURIComponent(df)}`);
  else if (dt) parts.push(`${field}=lte.${encodeURIComponent(dt)}`);
  return parts.length ? `&${parts.join('&')}` : '';
}

async function listLeads(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const pg = pageFromQuery(q || {});
  const filterQS = buildLeadsFilterQS(q || {});
  const url = `${baseUrl}/rest/v1/leads?select=${encodeURIComponent(LEADS_SELECT)}&order=last_seen_at.desc${filterQS}`;
  const r = await supabaseRest('GET', url, key, null, null, { range: pg.range, countExact: true });
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      return {
        ok: true,
        rows: Array.isArray(rows) ? rows : [],
        total: parseContentRangeTotal(r.contentRange),
        page: pg.page,
        perPage: pg.perPage,
      };
    } catch {
      return { ok: false, error: 'Invalid JSON from Supabase' };
    }
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

function buildAbandonedFilterQS(q) {
  const parts = [];
  const s = (v) => String(v || '').trim();
  if (s(q.stage)) parts.push(`stage=eq.${encodeURIComponent(s(q.stage))}`);
  if (s(q.utm_campaign)) parts.push(`utm_campaign=ilike.*${encodeURIComponent(s(q.utm_campaign))}*`);
  if (s(q.search)) {
    const x = encodeURIComponent(s(q.search));
    parts.push(`or=(email.ilike.*${x}*,checkout_session_id.ilike.*${x}*,phone.ilike.*${x}*)`);
  }
  if (s(q.date_from) && s(q.date_to)) {
    parts.push(
      `and=(last_event_at.gte.${encodeURIComponent(s(q.date_from))},last_event_at.lte.${encodeURIComponent(s(q.date_to))})`
    );
  } else if (s(q.date_from)) parts.push(`last_event_at=gte.${encodeURIComponent(s(q.date_from))}`);
  else if (s(q.date_to)) parts.push(`last_event_at=lte.${encodeURIComponent(s(q.date_to))}`);
  return parts.length ? `&${parts.join('&')}` : '';
}

async function listAbandonedCheckouts(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const pg = pageFromQuery(q || {});
  const filterQS = buildAbandonedFilterQS(q || {});
  const sel = [
    'id',
    'checkout_session_id',
    'lead_id',
    'email',
    'name',
    'phone',
    'product_slug',
    'stage',
    'razorpay_order_id',
    'amount_paise',
    'currency',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'referrer',
    'landing_path',
    'last_event_at',
    'abandoned_at',
    'converted_order_id',
    'converted_at',
    'meta',
    'created_at',
    'updated_at',
    'leads(session_id,utm_campaign,utm_source,utm_medium,landing_path)',
  ].join(',');
  const url = `${baseUrl}/rest/v1/abandoned_checkouts?select=${encodeURIComponent(sel)}&order=last_event_at.desc${filterQS}`;
  const r = await supabaseRest('GET', url, key, null, null, { range: pg.range, countExact: true });
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      return {
        ok: true,
        rows: Array.isArray(rows) ? rows : [],
        total: parseContentRangeTotal(r.contentRange),
        page: pg.page,
        perPage: pg.perPage,
      };
    } catch {
      return { ok: false, error: 'Invalid JSON from Supabase' };
    }
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

async function updateOrderStatus(orderId, orderStatus) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const id = String(orderId || '').trim();
  const st = String(orderStatus || '').trim().slice(0, 64);
  if (!id || !st) return { ok: false, error: 'order id and order_status required' };
  const url = `${baseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(id)}`;
  const r = await supabaseRest('PATCH', url, key, JSON.stringify({ order_status: st, updated_at: new Date().toISOString() }));
  if (r.code >= 200 && r.code < 300) return { ok: true };
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

async function getOrderPrePurchaseTimeline(orderId) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const id = String(orderId || '').trim();
  if (!id) return { ok: false, error: 'order id required' };
  const oq = `${baseUrl}/rest/v1/orders?id=eq.${encodeURIComponent(id)}&select=id,lead_id,paid_at,created_at,product_slug&limit=1`;
  const or = await supabaseRest('GET', oq, key);
  if (or.code < 200 || or.code >= 300) return { ok: false, error: or.body ? or.body.slice(0, 300) : `HTTP ${or.code}` };
  let order;
  try {
    const rows = JSON.parse(or.body);
    order = Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return { ok: false, error: 'Invalid order JSON' };
  }
  if (!order) return { ok: false, error: 'Order not found' };

  const paidAt = order.paid_at || order.created_at;
  const leadId = order.lead_id;

  const out = {
    orderId: order.id,
    leadId,
    paidAt,
    acquisition: leadId ? 'lead_attributed' : 'direct_purchase',
    events: [],
  };

  if (!leadId) {
    return { ok: true, ...out };
  }

  const evUrl = `${baseUrl}/rest/v1/lead_events?lead_id=eq.${encodeURIComponent(leadId)}&select=id,session_id,event_type,event_name,stage,path,referrer,utm_source,utm_medium,utm_campaign,meta,created_at&created_at=lte.${encodeURIComponent(paidAt)}&order=created_at.asc&limit=500`;
  const er = await supabaseRest('GET', evUrl, key);
  if (er.code >= 200 && er.code < 300) {
    try {
      const evs = JSON.parse(er.body);
      out.events = Array.isArray(evs) ? evs : [];
    } catch {
      out.events = [];
    }
  }

  return { ok: true, ...out };
}

async function getAdminAnalytics(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const { startIso, endIso, label } = resolveAnalyticsWindow(q || {});

  const countTable = async (path) => {
    const url = `${baseUrl}/rest/v1/${path}`;
    const r = await supabaseRest('GET', url, key, null, null, { range: '0-0', countExact: true });
    return parseContentRangeTotal(r.contentRange) ?? 0;
  };

  const leadsPeriodPath = `leads?select=id&and=(first_seen_at.gte.${encodeURIComponent(startIso)},first_seen_at.lt.${encodeURIComponent(endIso)})`;
  const leadsConvertedPeriodPath = `leads?select=id&and=(first_seen_at.gte.${encodeURIComponent(startIso)},first_seen_at.lt.${encodeURIComponent(endIso)})&converted_order_id=not.is.null`;

  const ordersPeriodPath = `orders?select=amount_paise,lead_id,currency&and=(paid_at.gte.${encodeURIComponent(startIso)},paid_at.lt.${encodeURIComponent(endIso)},payment_status.eq.paid)`;

  const leadsInPeriod = await countTable(leadsPeriodPath);
  const leadsConvertedInPeriod = await countTable(leadsConvertedPeriodPath);
  const leadConversionPct =
    leadsInPeriod > 0 ? Math.round((leadsConvertedInPeriod / leadsInPeriod) * 1000) / 10 : 0;

  const or = await supabaseRest(
    'GET',
    `${baseUrl}/rest/v1/${ordersPeriodPath}&limit=5000`,
    key
  );
  let ordersPeriodRows = [];
  if (or.code >= 200 && or.code < 300) {
    try {
      ordersPeriodRows = JSON.parse(or.body);
      if (!Array.isArray(ordersPeriodRows)) ordersPeriodRows = [];
    } catch {
      ordersPeriodRows = [];
    }
  }

  let revenuePaise = 0;
  let ordersFromLead = 0;
  let ordersDirect = 0;
  ordersPeriodRows.forEach((o) => {
    revenuePaise += Number(o.amount_paise) || 0;
    if (o.lead_id) ordersFromLead += 1;
    else ordersDirect += 1;
  });
  const ordersPaidCount = ordersPeriodRows.length;

  const allOrdersCount = await countTable('orders?select=id');
  const allLeadsCount = await countTable('leads?select=id');
  const allCustomersCount = await countTable('customers?select=id');

  const periodMetrics = {
    leadsCollected: leadsInPeriod,
    leadsConverted: leadsConvertedInPeriod,
    leadToOrderConversionPercent: leadConversionPct,
    ordersPaid: ordersPaidCount,
    revenuePaise,
    revenueInr: Math.round(revenuePaise) / 100,
    ordersAttributedToLead: ordersFromLead,
    ordersDirectPurchase: ordersDirect,
  };

  return {
    ok: true,
    timezone: TZ_IST,
    preset: label,
    periodStart: startIso,
    periodEnd: endIso,
    dayStart: startIso,
    dayEnd: endIso,
    today: periodMetrics,
    period: periodMetrics,
    allTime: {
      orders: allOrdersCount,
      leads: allLeadsCount,
      customers: allCustomersCount,
    },
  };
}

async function saveAnalyticsSnapshot(body) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const b = body && typeof body === 'object' ? body : {};
  const metrics = await getAdminAnalytics(b);
  if (!metrics.ok) return metrics;
  const { startIso, endIso } = resolveAnalyticsWindow(b);
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const row = {
    period_start: startIso,
    period_end: endIso,
    preset: metrics.preset || null,
    payload: metrics,
  };
  const ins = await supabaseRest('POST', `${baseUrl}/rest/v1/analytics_snapshots`, key, JSON.stringify(row));
  if (ins.code >= 200 && ins.code < 300) {
    return { ok: true };
  }
  return { ok: false, error: ins.body ? ins.body.slice(0, 400) : `HTTP ${ins.code}` };
}

async function listAnalyticsSnapshots(q) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const limit = Math.min(100, Math.max(1, parseInt(String((q && q.limit) || '20'), 10) || 20));
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const u = `${baseUrl}/rest/v1/analytics_snapshots?select=id,created_at,period_start,period_end,preset,payload&order=created_at.desc&limit=${limit}`;
  const r = await supabaseRest('GET', u, key);
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      return { ok: true, rows: Array.isArray(rows) ? rows : [] };
    } catch {
      return { ok: true, rows: [] };
    }
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

async function deleteLead(id) {
  if (!supabaseConfigured()) return { ok: false, error: 'Supabase not configured' };
  const { url: baseUrl, serviceRoleKey: key } = config.supabase;
  const url = `${baseUrl}/rest/v1/leads?id=eq.${encodeURIComponent(id)}`;
  const r = await supabaseRest('DELETE', url, key);
  if (r.code >= 200 && r.code < 300) {
    return { ok: true };
  }
  return { ok: false, error: r.body ? r.body.slice(0, 400) : `HTTP ${r.code}` };
}

module.exports = {
  upsertPaidOrder,
  listOrders,
  listCustomers,
  listLeads,
  listAbandonedCheckouts,
  supabaseConfigured,
  deleteLead,
  updateOrderStatus,
  getOrderPrePurchaseTimeline,
  getAdminAnalytics,
  getAdminAnalyticsWindow,
  saveAnalyticsSnapshot,
  listAnalyticsSnapshots,
};
