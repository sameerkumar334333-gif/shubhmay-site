const crypto = require('crypto');
const config = require('./config');
const { supabaseRest } = require('./supabaseRest');
const RZ_API = 'https://api.razorpay.com/v1';

const CONSULTANCY_PLANS = {
  consult_15: {
    code: 'consult_15',
    name: '15-Min Consultation',
    durationMinutes: 15,
    amountPaise: 149900,
    currency: 'INR',
  },
  consult_45: {
    code: 'consult_45',
    name: '45-Min Life Reading',
    durationMinutes: 45,
    amountPaise: 499900,
    currency: 'INR',
  },
};

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function options204(_req, res) {
  cors(res);
  res.status(204).end();
}

function str(v, max) {
  if (v == null || v === '') return null;
  return String(v).slice(0, max);
}

function resolvePlan(planCode) {
  const code = String(planCode || '').trim();
  return CONSULTANCY_PLANS[code] || CONSULTANCY_PLANS.consult_15;
}

function verifyPaymentSignature(orderId, paymentId, signature, secret) {
  const body = `${orderId}|${paymentId}`;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  if (!signature || expected.length !== String(signature).length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(String(signature), 'utf8'));
  } catch {
    return false;
  }
}

async function razorpayCreateOrder(payload) {
  const { keyId, keySecret } = config.razorpay;
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch(`${RZ_API}/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (data.error && (data.error.description || data.error.reason)) ||
      data.message ||
      `Razorpay HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function istDateParts(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const p = fmt.formatToParts(date);
  const y = p.find((x) => x.type === 'year')?.value;
  const m = p.find((x) => x.type === 'month')?.value;
  const d = p.find((x) => x.type === 'day')?.value;
  return { y, m, d };
}

function isoToIstDayLabel(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

function makeIstIso(y, m, d, hh, mm) {
  // Convert IST wall-clock time to UTC ISO string by subtracting +05:30.
  const utcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh) - 5, Number(mm) - 30, 0, 0);
  return new Date(utcMs).toISOString();
}

function getCandidateSlots(days = 7) {
  const slotsPerDay = [
    { hh: '10', mm: '00', label: '10:00 AM' },
    { hh: '12', mm: '00', label: '12:00 PM' },
    { hh: '15', mm: '00', label: '03:00 PM' },
    { hh: '18', mm: '00', label: '06:00 PM' },
  ];
  const now = new Date();
  const out = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);
    const { y, m, d } = istDateParts(day);
    const dayRow = {
      date: `${y}-${m}-${d}`,
      label: isoToIstDayLabel(`${y}-${m}-${d}T00:00:00.000Z`),
      slots: [],
    };
    for (const s of slotsPerDay) {
      const startIso = makeIstIso(y, m, d, s.hh, s.mm);
      const end = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
      // hide passed slots with 30-minute guard
      if (new Date(startIso).getTime() < Date.now() + 30 * 60 * 1000) continue;
      dayRow.slots.push({
        key: startIso,
        label: s.label,
        startIso,
        endIso: end,
        available: true,
      });
    }
    if (dayRow.slots.length) out.push(dayRow);
  }
  return out;
}

async function getBookedMap(baseUrl, key, minIso, maxIso) {
  const url = `${baseUrl}/rest/v1/consultancy_bookings?select=slot_start,status&status=eq.confirmed&slot_start=gte.${encodeURIComponent(
    minIso
  )}&slot_start=lte.${encodeURIComponent(maxIso)}&limit=1000`;
  const r = await supabaseRest('GET', url, key);
  const map = new Set();
  if (r.code >= 200 && r.code < 300) {
    try {
      const rows = JSON.parse(r.body);
      (Array.isArray(rows) ? rows : []).forEach((x) => {
        if (x?.slot_start) map.add(String(x.slot_start));
      });
    } catch {
      /* ignore */
    }
  }
  return map;
}

function handleConsultancyConfig(_req, res) {
  cors(res);
  const plans = Object.values(CONSULTANCY_PLANS).map((p) => ({
    code: p.code,
    name: p.name,
    durationMinutes: p.durationMinutes,
    amountPaise: p.amountPaise,
    amountRupees: p.amountPaise / 100,
    currency: p.currency,
  }));
  res.json({
    ok: true,
    plans,
    razorpayReady: Boolean(config.razorpay.keyId && config.razorpay.keySecret),
    razorpayKeyId: config.razorpay.keyId || null,
    timezone: 'Asia/Kolkata',
  });
}

async function handleConsultancyCreateOrder(req, res) {
  cors(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const { keyId, keySecret } = config.razorpay;
  if (!keyId || !keySecret) {
    res.status(503).json({ ok: false, error: 'Razorpay not configured' });
    return;
  }
  const b = req.body || {};
  const plan = resolvePlan(b.plan_code);
  const slotStart = String(b.slot_start || '').trim();
  if (!slotStart) {
    res.status(400).json({ ok: false, error: 'slot_start required' });
    return;
  }
  try {
    const order = await razorpayCreateOrder({
      amount: plan.amountPaise,
      currency: plan.currency,
      receipt: `consult_${Date.now()}`,
      notes: {
        product: 'consultancy',
        plan_code: plan.code,
        duration_minutes: String(plan.durationMinutes),
        slot_start: slotStart,
        customer_name: str(b.name, 120),
        customer_email: b.email ? String(b.email).trim().toLowerCase() : null,
        customer_phone: b.phone ? String(b.phone).replace(/\s/g, '').slice(0, 20) : null,
      },
    });
    res.json({
      ok: true,
      keyId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency || plan.currency,
      plan: {
        code: plan.code,
        name: plan.name,
        durationMinutes: plan.durationMinutes,
        amountPaise: plan.amountPaise,
      },
    });
  } catch (e) {
    res.status(502).json({ ok: false, error: e instanceof Error ? e.message : 'Failed to create order' });
  }
}

async function handleConsultancySlots(_req, res) {
  cors(res);
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) {
    res.status(503).json({ ok: false, error: 'Supabase not configured' });
    return;
  }
  const days = getCandidateSlots(7);
  const all = days.flatMap((d) => d.slots);
  if (!all.length) {
    res.json({ ok: true, timezone: 'Asia/Kolkata', days: [] });
    return;
  }
  const minIso = all[0].startIso;
  const maxIso = all[all.length - 1].endIso;
  const booked = await getBookedMap(url, serviceRoleKey, minIso, maxIso);
  days.forEach((d) => {
    d.slots.forEach((s) => {
      s.available = !booked.has(s.startIso);
    });
    d.slots = d.slots.filter((s) => s.available);
  });
  res.json({ ok: true, timezone: 'Asia/Kolkata', days: days.filter((d) => d.slots.length) });
}

async function handleConsultancyBook(req, res) {
  cors(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }
  const { url, serviceRoleKey } = config.supabase;
  if (!url || !serviceRoleKey) {
    res.status(503).json({ ok: false, error: 'Supabase not configured' });
    return;
  }
  const b = req.body || {};
  const name = str(b.name, 500);
  const email = b.email ? String(b.email).trim().toLowerCase() : null;
  const phone = b.phone ? String(b.phone).replace(/\s/g, '').slice(0, 20) : null;
  const slotStart = b.slot_start ? String(b.slot_start).trim() : '';
  const plan = resolvePlan(b.plan_code);
  const rzOrderId = String(b.razorpay_order_id || '').trim();
  const rzPaymentId = String(b.razorpay_payment_id || '').trim();
  const rzSignature = String(b.razorpay_signature || '').trim();
  if (!name || !email || !phone || !slotStart || !rzOrderId || !rzPaymentId || !rzSignature) {
    res.status(400).json({
      ok: false,
      error:
        'name, email, phone, slot_start, razorpay_order_id, razorpay_payment_id, razorpay_signature required',
    });
    return;
  }
  if (!verifyPaymentSignature(rzOrderId, rzPaymentId, rzSignature, config.razorpay.keySecret)) {
    res.status(400).json({ ok: false, error: 'Invalid payment signature' });
    return;
  }
  const slotEnd = new Date(new Date(slotStart).getTime() + 60 * 60 * 1000).toISOString();
  const row = {
    lead_id:
      b.lead_id && /^[0-9a-f-]{36}$/i.test(String(b.lead_id))
        ? String(b.lead_id)
        : null,
    session_id: str(b.session_id, 120),
    name,
    email,
    phone,
    topic: str(b.topic, 500),
    notes: str(b.notes, 2000),
    slot_start: slotStart,
    slot_end: slotEnd,
    timezone: 'Asia/Kolkata',
    status: 'confirmed',
    plan_code: plan.code,
    plan_name: plan.name,
    duration_minutes: plan.durationMinutes,
    amount_paise: plan.amountPaise,
    currency: plan.currency,
    razorpay_order_id: rzOrderId,
    razorpay_payment_id: rzPaymentId,
    payment_status: 'paid',
    meta: {
      source_page: str(b.source_page, 300),
      landing_path: str(b.landing_path, 1000),
      referrer: str(b.referrer, 2000),
      utm_source: str(b.utm_source, 128),
      utm_medium: str(b.utm_medium, 128),
      utm_campaign: str(b.utm_campaign, 256),
      utm_content: str(b.utm_content, 256),
      utm_term: str(b.utm_term, 256),
    },
  };
  const ins = await supabaseRest('POST', `${url}/rest/v1/consultancy_bookings`, serviceRoleKey, JSON.stringify(row));
  if (ins.code >= 200 && ins.code < 300) {
    res.json({ ok: true, slot_start: slotStart, timezone: 'Asia/Kolkata' });
    return;
  }
  const body = String(ins.body || '');
  if (ins.code === 409 || body.includes('consultancy_bookings_slot_start_uidx')) {
    res.status(409).json({ ok: false, error: 'Slot just got booked. Please pick another slot.' });
    return;
  }
  res.status(502).json({ ok: false, error: body.slice(0, 300) || `HTTP ${ins.code}` });
}

module.exports = {
  options204,
  handleConsultancyConfig,
  handleConsultancyCreateOrder,
  handleConsultancySlots,
  handleConsultancyBook,
};

