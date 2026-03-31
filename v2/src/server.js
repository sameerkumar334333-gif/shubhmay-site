const path = require('path');
const express = require('express');
const config = require('./config');
const {
  handleCreateKundliOrder,
  handleVerifyKundliPayment,
  handleRazorpayWebhook,
  handleKundliCheckoutConfig,
  options204: optionsCheckout204,
} = require('./checkoutKundli');
const {
  listOrders,
  listCustomers,
  listLeads,
  listAbandonedCheckouts,
  deleteLead,
  updateOrderStatus,
  getOrderPrePurchaseTimeline,
  getAdminAnalytics,
  getAdminAnalyticsWindow,
  saveAnalyticsSnapshot,
  listAnalyticsSnapshots,
} = require('./ordersDb');
const { requireAdmin } = require('./adminAuth');
const {
  handleTrackOptions,
  handleTrackLead,
  handleTrackLeadEvent,
  handleCheckoutEvent,
} = require('./trackApi');
const {
  options204: optionsConsultancy204,
  handleConsultancyConfig,
  handleConsultancyCreateOrder,
  handleConsultancySlots,
  handleConsultancyBook,
} = require('./consultancyApi');

const app = express();

function asyncRoute(fn) {
  return function asyncRouteHandler(req, res, next) {
    Promise.resolve(fn(req, res)).catch(next);
  };
}
const publicDir = path.join(__dirname, '..', 'public');

app.set('trust proxy', 1);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabase: {
      url: Boolean(config.supabase.url),
      serviceRole: Boolean(config.supabase.serviceRoleKey),
      anon: Boolean(config.supabase.anonKey),
      schema: config.supabase.schema || 'v2',
    },
    ordersDb: Boolean(config.supabase.url && config.supabase.serviceRoleKey),
    razorpay: Boolean(config.razorpay.keyId && config.razorpay.keySecret),
    adminApi: Boolean(config.adminSecret),
  });
});

app.get('/api/supabase-public.json', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const { url, anonKey } = config.supabase;
  if (!url || !anonKey) {
    res.status(503).json({
      ok: false,
      error: 'Set SUPABASE_URL and SUPABASE_ANON_KEY in .env (optional; HTML can keep inline keys).',
    });
    return;
  }
  res.json({ supabaseUrl: url, supabaseAnonKey: anonKey });
});

const jsonParser = express.json({ limit: '2mb' });

app.use((req, res, next) => {
  if (req.path === '/api/webhooks/razorpay' && req.method === 'POST') return next();
  jsonParser(req, res, next);
});

app.get('/api/checkout/kundli/config', handleKundliCheckoutConfig);

app.options('/api/checkout/kundli/order', optionsCheckout204);
app.post('/api/checkout/kundli/order', handleCreateKundliOrder);
app.options('/api/checkout/kundli/verify', optionsCheckout204);
app.post('/api/checkout/kundli/verify', asyncRoute(handleVerifyKundliPayment));

app.post(
  '/api/webhooks/razorpay',
  express.raw({ type: 'application/json' }),
  asyncRoute(handleRazorpayWebhook)
);

app.options('/api/track/lead', handleTrackOptions);
app.post('/api/track/lead', asyncRoute(handleTrackLead));
app.options('/api/track/lead-event', handleTrackOptions);
app.post('/api/track/lead-event', asyncRoute(handleTrackLeadEvent));
app.options('/api/track/checkout-event', handleTrackOptions);
app.post('/api/track/checkout-event', asyncRoute(handleCheckoutEvent));
app.options('/api/consultancy/slots', optionsConsultancy204);
app.get('/api/consultancy/config', handleConsultancyConfig);
app.get('/api/consultancy/slots', asyncRoute(handleConsultancySlots));
app.options('/api/consultancy/order', optionsConsultancy204);
app.post('/api/consultancy/order', asyncRoute(handleConsultancyCreateOrder));
app.options('/api/consultancy/book', optionsConsultancy204);
app.post('/api/consultancy/book', asyncRoute(handleConsultancyBook));

function adminList(fn, key) {
  return (req, res) => {
    if (!requireAdmin(req, res)) return;
    fn(req.query)
      .then((out) => {
        if (out.ok) {
          const payload = { ok: true, [key]: out.rows };
          if (out.total != null) payload.total = out.total;
          if (out.page != null) payload.page = out.page;
          if (out.perPage != null) payload.perPage = out.perPage;
          res.json(payload);
        } else {
          res.status(502).json({ ok: false, error: out.error || 'List failed' });
        }
      })
      .catch((err) => {
        console.error(err);
        res.status(500).json({ ok: false, error: 'Server error' });
      });
  };
}

app.get('/api/admin/ping', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json({ ok: true });
});

app.get('/api/admin/orders', adminList(listOrders, 'orders'));
app.get('/api/admin/customers', adminList(listCustomers, 'customers'));
app.get('/api/admin/leads', adminList(listLeads, 'leads'));
app.get('/api/admin/abandoned-checkouts', adminList(listAbandonedCheckouts, 'abandonedCheckouts'));

app.get('/api/admin/date-window', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json(getAdminAnalyticsWindow(req.query));
});

app.get('/api/admin/analytics', (req, res) => {
  if (!requireAdmin(req, res)) return;
  getAdminAnalytics(req.query)
    .then((out) => {
      if (out.ok) res.json(out);
      else res.status(502).json({ ok: false, error: out.error || 'Analytics failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

app.post('/api/admin/analytics/snapshot', (req, res) => {
  if (!requireAdmin(req, res)) return;
  saveAnalyticsSnapshot(req.body || {})
    .then((out) => {
      if (out.ok) res.json({ ok: true });
      else res.status(502).json({ ok: false, error: out.error || 'Snapshot failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

app.get('/api/admin/analytics/snapshots', (req, res) => {
  if (!requireAdmin(req, res)) return;
  listAnalyticsSnapshots(req.query)
    .then((out) => {
      if (out.ok) res.json({ ok: true, snapshots: out.rows });
      else res.status(502).json({ ok: false, error: out.error || 'List failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

app.get('/api/admin/orders/:id/pre-purchase-timeline', (req, res) => {
  if (!requireAdmin(req, res)) return;
  getOrderPrePurchaseTimeline(req.params.id)
    .then((out) => {
      if (out.ok) res.json(out);
      else res.status(out.error === 'Order not found' ? 404 : 502).json({ ok: false, error: out.error || 'Failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

app.patch('/api/admin/orders/:id', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const st = req.body && req.body.order_status != null ? String(req.body.order_status) : '';
  updateOrderStatus(req.params.id, st)
    .then((out) => {
      if (out.ok) res.json({ ok: true });
      else res.status(400).json({ ok: false, error: out.error || 'Update failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

app.delete('/api/admin/leads/:id', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const id = String(req.params.id || '').trim();
  if (!id) {
    res.status(400).json({ ok: false, error: 'Missing lead id' });
    return;
  }
  deleteLead(id)
    .then((out) => {
      if (out.ok) res.json({ ok: true });
      else res.status(502).json({ ok: false, error: out.error || 'Delete failed' });
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ ok: false, error: 'Server error' });
    });
});

function sendHtml(rel) {
  return (_req, res) => {
    res.sendFile(path.join(publicDir, rel));
  };
}

function sendAdmin(_req, res) {
  res.sendFile(path.join(publicDir, 'admin', 'index.html'));
}

function sendLegacyConsultancy(_req, res) {
  // Serve the original root page exactly as-is for matching UI/UX.
  res.sendFile(path.join(__dirname, '..', '..', 'consultancy.html'));
}

app.get('/freevedictools.html', (_req, res) => res.redirect(301, '/freevedictools'));

app.get('/admin', sendAdmin);
app.get('/admin/', sendAdmin);
app.get('/products/consultancy', sendLegacyConsultancy);
app.get('/products/consultancy/', sendLegacyConsultancy);

const cleanPaths = [
  ['/lp/kundli', 'lp/kundli.html'],
  ['/lp/kundli/', 'lp/kundli.html'],
  ['/lp/kundli-checkout', 'lp/kundli-checkout.html'],
  ['/lp/kundli-checkout/', 'lp/kundli-checkout.html'],
  // Universal product URLs for Kundli funnel
  ['/products/kundli', 'lp/kundli.html'],
  ['/products/kundli/', 'lp/kundli.html'],
  ['/products/kundli-checkout', 'lp/kundli-checkout.html'],
  ['/products/kundli-checkout/', 'lp/kundli-checkout.html'],
  ['/products/consultancy-checkout', 'consultancy-checkout.html'],
  ['/products/consultancy-checkout/', 'consultancy-checkout.html'],
  ['/kundli-preview', 'kundli-preview.html'],
  ['/kundli-preview/', 'kundli-preview.html'],
  ['/lps/kundli-preview', 'kundli-preview.html'],
  ['/lps/kundli-preview/', 'kundli-preview.html'],
  ['/freevedictools', 'freevedictools.html'],
  ['/freevedictools/', 'freevedictools.html'],
  ['/metal', 'free-metal-finder-tool.html'],
  ['/metal/', 'free-metal-finder-tool.html'],
  ['/free-metal-finder-tool', 'free-metal-finder-tool.html'],
  ['/free-metal-finder-tool/', 'free-metal-finder-tool.html'],
];

for (const [url, file] of cleanPaths) {
  app.get(url, sendHtml(file));
}

app.use(express.static(publicDir, { index: ['index.html'] }));

app.use((req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

app.use((err, _req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Server error' });
});

app.listen(config.port, () => {
  console.log(`ShubhMay v2 — http://127.0.0.1:${config.port}/  (health: /api/health)`);
});
