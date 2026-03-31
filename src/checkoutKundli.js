const crypto = require('crypto');
const config = require('./config');
const { upsertPaidOrder } = require('./ordersDb');

const RZ_API = 'https://api.razorpay.com/v1';

function corsCheckout(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function options204(_req, res) {
  corsCheckout(res);
  res.status(204).end();
}

function verifyPaymentSignature(orderId, paymentId, signature, secret) {
  const body = `${orderId}|${paymentId}`;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  if (expected.length !== signature.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'));
  } catch {
    return false;
  }
}

function verifyWebhookSignature(rawBody, receivedSig, secret) {
  if (!secret || !receivedSig) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  if (expected.length !== receivedSig.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(receivedSig, 'utf8'));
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

async function handleCreateKundliOrder(req, res) {
  corsCheckout(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const { keyId, keySecret } = config.razorpay;
  if (!keyId || !keySecret) {
    res.status(503).json({
      ok: false,
      error: 'Razorpay not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env',
    });
    return;
  }

  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  const phone = String(body.phone || '').replace(/\s/g, '');
  const dob = String(body.dob || '').trim();
  const tob = String(body.tob || '').trim();
  const birthPlace = String(body.birth_place || '').trim();
  const language = String(body.language || '').trim();
  const coupon = String(body.coupon || '').trim();
  const leadId = String(body.lead_id || '').trim();
  const checkoutSessionId = String(body.checkout_session_id || '').trim();

  if (!name || !email || !phone) {
    res.status(400).json({ ok: false, error: 'name, email, and phone are required' });
    return;
  }
  if (!dob || !tob || !birthPlace) {
    res.status(400).json({
      ok: false,
      error: 'date of birth, time of birth, and birth place are required',
    });
    return;
  }

  const { kundliAmountPaise, currency } = config.razorpay;
  const receipt = `knd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const order = await razorpayCreateOrder({
      amount: kundliAmountPaise,
      currency,
      receipt,
      notes: {
        product: 'premium_kundli_report',
        customer_name: name.slice(0, 200),
        customer_email: email.slice(0, 200),
        customer_phone: phone.slice(0, 20),
        dob: dob.slice(0, 32),
        tob: tob.slice(0, 16),
        birth_place: birthPlace.slice(0, 200),
        language: language.slice(0, 32),
        coupon: coupon.slice(0, 64),
        ...(leadId ? { lead_id: leadId.slice(0, 64) } : {}),
        ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId.slice(0, 128) } : {}),
      },
    });

    res.json({
      ok: true,
      keyId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      receipt: order.receipt,
      prefill: { name, email, contact: phone },
    });
  } catch (e) {
    res.status(502).json({
      ok: false,
      error: e instanceof Error ? e.message : 'Order failed',
    });
  }
}

async function handleVerifyKundliPayment(req, res) {
  corsCheckout(res);
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const { keySecret } = config.razorpay;
  if (!keySecret) {
    res.status(503).json({ ok: false, error: 'Razorpay not configured' });
    return;
  }

  const b = req.body || {};
  const orderId = String(b.razorpay_order_id || '').trim();
  const paymentId = String(b.razorpay_payment_id || '').trim();
  const signature = String(b.razorpay_signature || '').trim();

  if (!orderId || !paymentId || !signature) {
    res.status(400).json({ ok: false, error: 'Missing payment verification fields' });
    return;
  }

  const valid = verifyPaymentSignature(orderId, paymentId, signature, keySecret);
  if (!valid) {
    res.status(400).json({ ok: false, error: 'Invalid signature' });
    return;
  }

  const db = await upsertPaidOrder(orderId, paymentId);

  res.json({
    ok: true,
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    message: 'Payment verified.',
    saved: db.ok,
    dbSkipped: Boolean(db.skipped),
    dbError: db.ok || db.skipped ? undefined : db.error,
  });
}

async function handleRazorpayWebhook(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
  const secret = config.razorpay.webhookSecret;
  const sig = req.get('x-razorpay-signature') || '';

  if (!secret) {
    res.status(503).json({ ok: false, error: 'Set RAZORPAY_WEBHOOK_SECRET to accept webhooks' });
    return;
  }
  if (!verifyWebhookSignature(raw, sig, secret)) {
    res.status(400).json({ ok: false, error: 'Invalid webhook signature' });
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    res.status(400).json({ ok: false, error: 'Invalid JSON' });
    return;
  }

  const event = payload.event;
  if (event === 'payment.captured') {
    const payment = payload.payload?.payment?.entity;
    const orderId = payment?.order_id != null ? String(payment.order_id).trim() : '';
    const paymentId = payment?.id != null ? String(payment.id).trim() : '';
    if (orderId && paymentId) {
      const db = await upsertPaidOrder(orderId, paymentId);
      if (!db.ok && !db.skipped) {
        console.error('[razorpay webhook] order upsert failed:', db.error);
      }
    }
  }

  res.json({ ok: true, received: event });
}

function handleKundliCheckoutConfig(_req, res) {
  const { kundliAmountPaise, currency, keyId } = config.razorpay;
  const mapsKey = config.googleMapsBrowserKey || '';
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.json({
    productName: 'Personalized Premium Kundli Report',
    productSlug: 'premium_kundli_report',
    amountPaise: kundliAmountPaise,
    amountRupees: kundliAmountPaise / 100,
    currency,
    razorpayReady: Boolean(keyId && config.razorpay.keySecret),
    /** Only present when set in .env — page loads Places only then (avoids broken Maps error UI). */
    googleMapsBrowserKey: mapsKey || undefined,
  });
}

module.exports = {
  handleCreateKundliOrder,
  handleVerifyKundliPayment,
  handleRazorpayWebhook,
  handleKundliCheckoutConfig,
  options204,
};
