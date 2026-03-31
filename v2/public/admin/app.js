(function () {
  var STORAGE_KEY = 'shubhmay_admin_secret';
  var titles = {
    dashboard: 'Dashboard',
    orders: 'Orders',
    customers: 'Customers',
    leads: 'Leads',
    abandoned: 'Abandoned checkouts',
    settings: 'Settings',
  };

  var currentPanel = 'dashboard';
  var adminConnected = false;
  var lastVerifiedSecret = '';
  var serverAdminApiEnabled = true;

  function migrateStorage() {
    try {
      var ss = sessionStorage.getItem(STORAGE_KEY);
      if (ss && !localStorage.getItem(STORAGE_KEY)) {
        localStorage.setItem(STORAGE_KEY, ss);
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch (e) {}
  }

  function loadStoredSecret() {
    try {
      return localStorage.getItem(STORAGE_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function saveStoredSecret(s) {
    try {
      if (s) localStorage.setItem(STORAGE_KEY, s);
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
  }

  var secretInput = document.getElementById('adminSecretInput');
  var connectBtn = document.getElementById('adminConnectBtn');
  var disconnectBtn = document.getElementById('adminDisconnectBtn');

  migrateStorage();
  if (secretInput) {
    var stored = loadStoredSecret();
    if (stored) secretInput.value = stored;
  }

  function getSecret() {
    return secretInput ? secretInput.value.trim() : '';
  }

  function canAuth() {
    return adminConnected && lastVerifiedSecret && getSecret() === lastVerifiedSecret;
  }

  function authHeaders() {
    return { 'X-Admin-Secret': getSecret() };
  }

  function updateDisconnectBtn() {
    if (disconnectBtn) disconnectBtn.classList.toggle('hidden', !canAuth());
  }

  function updateAdminPill() {
    var el = document.getElementById('adminConnPill');
    if (!el) return;
    el.className = 'pill pill--admin';
    if (!serverAdminApiEnabled) {
      el.textContent = 'Admin API off on server';
      el.classList.add('pill--bad');
      return;
    }
    if (el.dataset.checking === '1') {
      el.textContent = 'Admin: verifying…';
      return;
    }
    if (canAuth()) {
      el.textContent = 'Admin: connected';
      el.classList.add('pill--ok');
    } else if (getSecret()) {
      el.textContent = 'Admin: not connected — click Connect';
      el.classList.add('pill--bad');
    } else {
      el.textContent = 'Admin: not connected';
    }
  }

  function verifyAdmin(secret) {
    return fetch('/api/admin/ping', { headers: { 'X-Admin-Secret': secret } }).then(function (r) {
      if (r.status === 503) return { ok: false, reason: 'server' };
      if (r.ok) return { ok: true };
      return { ok: false, reason: 'bad' };
    });
  }

  function applyVerifyResult(res, secret) {
    if (res.ok) {
      lastVerifiedSecret = secret;
      adminConnected = true;
      saveStoredSecret(secret);
    } else {
      adminConnected = false;
      lastVerifiedSecret = '';
      if (res.reason === 'bad') {
        saveStoredSecret('');
        if (secretInput) secretInput.value = '';
      }
    }
    updateAdminPill();
    updateDisconnectBtn();
  }

  function showPanel(id) {
    currentPanel = id;
    document.querySelectorAll('main section.panel').forEach(function (el) {
      var pid = (el.id || '').replace(/^panel-/, '');
      if (pid === id) el.classList.remove('hidden');
      else el.classList.add('hidden');
    });
    document.querySelectorAll('.nav-item[data-panel]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-panel') === id);
    });
    var t = document.getElementById('pageTitle');
    if (t) t.textContent = titles[id] || 'Admin';
    loadCurrentPanel();
  }

  document.querySelectorAll('.nav-item[data-panel]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      showPanel(a.getAttribute('data-panel'));
    });
  });

  if (secretInput) {
    secretInput.addEventListener('input', function () {
      if (getSecret() !== lastVerifiedSecret) {
        adminConnected = false;
      }
      updateAdminPill();
      updateDisconnectBtn();
    });
    secretInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') handleConnect();
    });
  }

  function handleConnect() {
    var secret = getSecret();
    if (!secret) {
      updateAdminPill();
      return;
    }
    var pill = document.getElementById('adminConnPill');
    if (pill) pill.dataset.checking = '1';
    updateAdminPill();
    verifyAdmin(secret).then(function (res) {
      if (pill) delete pill.dataset.checking;
      applyVerifyResult(res, secret);
      if (canAuth()) loadCurrentPanel();
    });
  }

  function handleDisconnect() {
    saveStoredSecret('');
    adminConnected = false;
    lastVerifiedSecret = '';
    if (secretInput) secretInput.value = '';
    var dashCard = document.getElementById('dashSummary');
    if (dashCard) dashCard.hidden = true;
    var dashApi = document.getElementById('dashApiSummary');
    if (dashApi) dashApi.hidden = true;
    var snapCard = document.getElementById('dashSnapshotsCard');
    if (snapCard) snapCard.hidden = true;
    updateAdminPill();
    updateDisconnectBtn();
  }

  if (connectBtn) connectBtn.addEventListener('click', handleConnect);
  if (disconnectBtn) disconnectBtn.addEventListener('click', handleDisconnect);

  function esc(s) {
    if (s == null || s === '') return '—';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtTs(iso) {
    if (!iso) return '—';
    try {
      var d = new Date(iso);
      if (Number.isNaN(d.getTime())) return esc(iso);
      return esc(d.toLocaleString());
    } catch {
      return esc(iso);
    }
  }

  function fmtMoneyPaise(paise, currency) {
    if (paise == null || paise === '') return '—';
    var n = Number(paise);
    if (!Number.isFinite(n)) return '—';
    var cur = currency || 'INR';
    return '₹' + (n / 100).toFixed(2) + ' ' + cur;
  }

  var ordersPage = 1;
  var leadsPage = 1;
  var customersPage = 1;
  var abandonedPage = 1;

  function dtLocalToIso(v) {
    if (!v || typeof v !== 'string') return '';
    var d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString();
  }

  function isoToDatetimeLocal(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    function pad(n) {
      return String(n).padStart(2, '0');
    }
    return (
      d.getFullYear() +
      '-' +
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      'T' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    );
  }

  var DATE_PANEL_IDS = {
    orders: ['ordersFilterDateFrom', 'ordersFilterDateTo'],
    customers: ['customersFilterDateFrom', 'customersFilterDateTo'],
    leads: ['leadsFilterDateFrom', 'leadsFilterDateTo'],
    abandoned: ['abandonedFilterDateFrom', 'abandonedFilterDateTo'],
  };

  var dashPreset = 'today';

  function updateDashChipActive() {
    document.querySelectorAll('[data-dash-preset]').forEach(function (b) {
      b.classList.toggle('filter-chip--active', b.getAttribute('data-dash-preset') === dashPreset);
    });
  }

  function buildAnalyticsQuery() {
    var p = new URLSearchParams();
    var df = document.getElementById('dashDateFrom');
    var dt = document.getElementById('dashDateTo');
    if (df && dt && df.value && dt.value) {
      p.set('date_from', dtLocalToIso(df.value));
      p.set('date_to', dtLocalToIso(dt.value));
    } else {
      p.set('preset', dashPreset || 'today');
    }
    return p.toString();
  }

  function applyDatePresetForPanel(panel, preset) {
    if (!canAuth()) return;
    var ids = DATE_PANEL_IDS[panel];
    if (!ids) return;
    fetch('/api/admin/date-window?' + new URLSearchParams({ preset: preset }), { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (w) {
        if (!w || !w.ok) return;
        var df = document.getElementById(ids[0]);
        var dt = document.getElementById(ids[1]);
        if (df) df.value = isoToDatetimeLocal(w.startIso);
        if (dt) df.value = isoToDatetimeLocal(w.endIso);
        if (panel === 'orders') {
          ordersPage = 1;
          loadOrders();
        } else if (panel === 'customers') {
          customersPage = 1;
          loadCustomers();
        } else if (panel === 'leads') {
          leadsPage = 1;
          loadLeads();
        } else if (panel === 'abandoned') {
          abandonedPage = 1;
          loadAbandoned();
        }
      })
      .catch(function () {});
  }

  function loadSnapshotsList() {
    var ul = document.getElementById('dashSnapshotsList');
    var card = document.getElementById('dashSnapshotsCard');
    if (!ul || !card) return;
    if (!canAuth()) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    fetch('/api/admin/analytics/snapshots?limit=15', { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.ok) {
          ul.innerHTML = '<li class="snapshots-empty">Could not load snapshots.</li>';
          return;
        }
        var rows = j.snapshots || [];
        if (!rows.length) {
          ul.innerHTML = '<li class="snapshots-empty">No snapshots yet — use “Save snapshot” after picking a range.</li>';
          return;
        }
        ul.innerHTML = '';
        rows.forEach(function (row) {
          var li = document.createElement('li');
          li.className = 'snapshots-item';
          var p = row.payload && row.payload.period ? row.payload.period : {};
          var rev = p.revenueInr != null ? '₹' + Number(p.revenueInr).toFixed(2) : '—';
          var conv = p.leadToOrderConversionPercent != null ? p.leadToOrderConversionPercent + '% L→O' : '—';
          li.innerHTML =
            '<span class="snapshots-meta">' +
            fmtTs(row.created_at) +
            '</span> <span class="snapshots-preset">' +
            esc(row.preset || '') +
            '</span> · leads ' +
            esc(String(p.leadsCollected != null ? p.leadsCollected : '—')) +
            ' · orders ' +
            esc(String(p.ordersPaid != null ? p.ordersPaid : '—')) +
            ' · ' +
            esc(conv) +
            ' · rev ' +
            esc(rev);
          ul.appendChild(li);
        });
      })
      .catch(function () {
        ul.innerHTML = '<li class="snapshots-empty">Network error loading snapshots.</li>';
      });
  }

  function setPagination(prefix, page, perPage, total) {
    var info = document.getElementById(prefix + 'PageInfo');
    var pag = document.getElementById(prefix + 'Pagination');
    if (!info || !pag) return;
    var t = total != null ? total : 0;
    var lastPage = Math.max(1, Math.ceil(t / (perPage || 10)) || 1);
    info.textContent = 'Page ' + page + ' / ' + lastPage + ' · ' + t + ' total';
    pag.classList.toggle('hidden', t === 0);
    var prev = document.getElementById(prefix + 'PagePrev');
    var next = document.getElementById(prefix + 'PageNext');
    if (prev) prev.disabled = page <= 1;
    if (next) next.disabled = page >= lastPage;
  }

  function setMsg(el, text, isErr) {
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.style.color = isErr ? '#e8a598' : 'var(--muted)';
  }

  var detailModal = document.getElementById('detailModal');
  var detailModalBody = document.getElementById('detailModalBody');
  var detailTitle = document.getElementById('detailModalTitle');

  function sectionHtml(heading, inner) {
    return (
      '<section class="detail-section"><h3 class="detail-subhead">' +
      esc(heading) +
      '</h3>' +
      inner +
      '</section>'
    );
  }

  function kvRow(label, value, mono) {
    var v = value;
    if (v == null || v === '') v = '—';
    else if (typeof v === 'object') v = JSON.stringify(v);
    var cls = 'detail-v' + (mono ? ' detail-v--mono' : '');
    return (
      '<div class="detail-kv"><span class="detail-k">' +
      esc(label) +
      '</span><span class="' +
      cls +
      '">' +
      esc(String(v)) +
      '</span></div>'
    );
  }

  function flatObjectKv(obj) {
    if (!obj || typeof obj !== 'object') return kvRow('—', '');
    var keys = Object.keys(obj);
    if (!keys.length) return kvRow('(empty)', '—');
    return keys
      .map(function (k) {
        var val = obj[k];
        if (val && typeof val === 'object') val = JSON.stringify(val);
        return kvRow(k, val, true);
      })
      .join('');
  }

  function renderOrderDetail(row) {
    var o = row || {};
    var cust = o.customers && typeof o.customers === 'object' ? o.customers : null;
    var lead = o.leads && typeof o.leads === 'object' ? o.leads : null;
    var ab = o.abandoned_checkouts && typeof o.abandoned_checkouts === 'object' ? o.abandoned_checkouts : null;
    var notes = o.razorpay_notes;

    var orderBlock =
      kvRow('Order ID', o.id, true) +
      kvRow(
        'Acquisition',
        o.lead_id
          ? 'Lead-attributed (session tracked before checkout)'
          : 'Direct purchase — no lead_id on order (guest / email-only checkout)'
      ) +
      kvRow('Product', o.product_slug) +
      kvRow('Order status', o.order_status) +
      kvRow('Payment status', o.payment_status) +
      kvRow('Amount', fmtMoneyPaise(o.amount_paise, o.currency)) +
      kvRow('Currency', o.currency) +
      kvRow('Razorpay order ID', o.razorpay_order_id, true) +
      kvRow('Razorpay payment ID', o.razorpay_payment_id, true) +
      kvRow('Receipt', o.receipt) +
      kvRow('Date of birth', o.dob) +
      kvRow('Time of birth', o.tob) +
      kvRow('Birth place', o.birth_place) +
      kvRow('Report language', o.language) +
      kvRow('Coupon', o.coupon) +
      kvRow('Created at', fmtTs(o.created_at)) +
      kvRow('Updated at', fmtTs(o.updated_at)) +
      kvRow('Paid at', fmtTs(o.paid_at)) +
      kvRow('Customer ID (FK)', o.customer_id, true) +
      kvRow('Lead ID (FK)', o.lead_id, true) +
      kvRow('Abandoned checkout ID (FK)', o.abandoned_checkout_id, true);

    var html = sectionHtml('Order', orderBlock);

    if (cust) {
      html +=
        sectionHtml(
          'Linked customer',
          kvRow('Email', cust.email) +
            kvRow('Name', cust.name) +
            kvRow('Phone', cust.phone) +
            kvRow('Paying customer', cust.is_paying_customer ? 'Yes' : 'No') +
            kvRow('First paid', fmtTs(cust.first_paid_at)) +
            kvRow('Total spent', fmtMoneyPaise(cust.total_spent_paise, 'INR')) +
            kvRow('Customer since', fmtTs(cust.created_at))
        );
    }

    if (lead) {
      html +=
        sectionHtml(
          'Lead & tracking',
          kvRow('Session ID', lead.session_id, true) +
            kvRow('Lead status', lead.lead_status) +
            kvRow('Email', lead.email) +
            kvRow('Name', lead.name) +
            kvRow('Phone', lead.phone) +
            kvRow('UTM source', lead.utm_source) +
            kvRow('UTM medium', lead.utm_medium) +
            kvRow('UTM campaign', lead.utm_campaign) +
            kvRow('Landing path', lead.landing_path) +
            kvRow('Referrer', lead.referrer) +
            kvRow('Source page', lead.source_page) +
            kvRow('First seen', fmtTs(lead.first_seen_at)) +
            kvRow('Last seen', fmtTs(lead.last_seen_at))
        );
    }

    if (ab) {
      html +=
        sectionHtml(
          'Abandoned checkout (context)',
          kvRow('Checkout session', ab.checkout_session_id, true) +
            kvRow('Stage', ab.stage) +
            kvRow('Abandoned at', fmtTs(ab.abandoned_at)) +
            kvRow('Last event', fmtTs(ab.last_event_at)) +
            kvRow('UTM source', ab.utm_source) +
            kvRow('UTM medium', ab.utm_medium) +
            kvRow('UTM campaign', ab.utm_campaign)
        );
    }

    if (notes && typeof notes === 'object') {
      html += sectionHtml('Razorpay order notes', flatObjectKv(notes));
    } else if (notes) {
      html += sectionHtml('Razorpay order notes', kvRow('Raw', String(notes), true));
    }

    return html;
  }

  function renderPrePurchaseTimeline(data) {
    if (!data || data.ok === false) {
      return sectionHtml('Pre-purchase activity', '<p class="detail-muted">Could not load timeline.</p>');
    }
    if (data.acquisition === 'direct_purchase' || !data.leadId) {
      return sectionHtml(
        'Pre-purchase activity',
        '<p class="detail-muted">Direct purchase — no lead session linked. User may have paid without prior <code>/api/track/lead</code> session, or lead was not passed in Razorpay notes.</p>'
      );
    }
    var evs = data.events || [];
    if (!evs.length) {
      return sectionHtml(
        'Pre-purchase activity',
        '<p class="detail-muted">No lead_events stored before payment time for this lead.</p>'
      );
    }
    var cards = evs
      .map(function (ev) {
        var when = fmtTs(ev.created_at);
        var title = (ev.event_type || '') + ' · ' + (ev.event_name || ev.stage || '');
        var path = ev.path ? '<div class="timeline-event-path">' + esc(ev.path) + '</div>' : '';
        var ref = ev.referrer ? '<div class="timeline-event-utm">Ref: ' + esc(ev.referrer) + '</div>' : '';
        var utm = [ev.utm_source, ev.utm_medium, ev.utm_campaign].filter(Boolean).join(' · ');
        var utmLine = utm ? '<div class="timeline-event-utm">UTM: ' + esc(utm) + '</div>' : '';
        var meta =
          ev.meta && typeof ev.meta === 'object'
            ? '<div class="timeline-event-meta">' + esc(JSON.stringify(ev.meta).slice(0, 400)) + '</div>'
            : '';
        return (
          '<article class="timeline-event-card"><div class="timeline-event-time">' +
          esc(when) +
          '</div><div class="timeline-event-title">' +
          esc(title) +
          '</div>' +
          path +
          ref +
          utmLine +
          meta +
          '</article>'
        );
      })
      .join('');
    return sectionHtml(
      'Pre-purchase activity (before payment)',
      '<p class="detail-muted" style="margin-bottom:10px;">Chronological events for lead <code>' +
        esc(String(data.leadId || '')) +
        '</code> up to paid time.</p><div class="timeline-scroll">' +
        cards +
        '</div>'
    );
  }

  function renderCustomerDetail(row) {
    var c = row || {};
    var html =
      sectionHtml(
        'Customer',
        kvRow('ID', c.id, true) +
          kvRow('Email', c.email) +
          kvRow('Name', c.name) +
          kvRow('Phone', c.phone) +
          kvRow('Paying', c.is_paying_customer ? 'Yes' : 'No') +
          kvRow('First paid', fmtTs(c.first_paid_at)) +
          kvRow('Total spent', fmtMoneyPaise(c.total_spent_paise, 'INR')) +
          kvRow('Notes', c.notes) +
          kvRow('Created', fmtTs(c.created_at)) +
          kvRow('Updated', fmtTs(c.updated_at))
      );
    if (c.meta && typeof c.meta === 'object') {
      html += sectionHtml('Meta', flatObjectKv(c.meta));
    }
    return html;
  }

  function phoneLooksValidIN(p) {
    if (!p || typeof p !== 'string') return false;
    var d = p.replace(/\D/g, '');
    return d.length === 10 && /^[6-9]/.test(d);
  }

  function leadJourneySteps(L) {
    var ev = Array.isArray(L.lead_events) ? L.lead_events : [];
    var orders = Array.isArray(L.orders) ? L.orders : [];
    var abandoned = Array.isArray(L.abandoned_checkouts) ? L.abandoned_checkouts : [];
    var bookings = Array.isArray(L.consultancy_bookings) ? L.consultancy_bookings : [];

    function hasCtaOrDeepEngagement() {
      return ev.some(function (e) {
        var n = String(e.event_name || '').toLowerCase();
        var t = String(e.event_type || '').toLowerCase();
        if (n.indexOf('cta') >= 0) return true;
        if (n === 'rashi_selected' || n === 'metal_finder_phone_submit' || n === 'whatsapp_click') return true;
        if (t === 'checkout' && n && n !== 'page_view') return true;
        if (t === 'metal_finder' && n && n !== 'page_view' && n !== 'lead_upsert' && n !== 'lead_created')
          return true;
        return false;
      });
    }

    var visited = true;
    var engaged =
      hasCtaOrDeepEngagement() ||
      abandoned.length > 0 ||
      orders.length > 0 ||
      bookings.length > 0;
    var phoneSaved =
      phoneLooksValidIN(L.phone) ||
      ev.some(function (e) {
        return String(e.event_name || '') === 'metal_finder_phone_submit';
      });
    var checkoutStarted =
      abandoned.length > 0 ||
      ev.some(function (e) {
        return String(e.event_type || '') === 'checkout';
      });
    var paidOrBooked =
      orders.length > 0 ||
      !!L.converted_order_id ||
      bookings.some(function (b) {
        return (b.payment_status || '').toLowerCase() === 'paid' || (b.status || '') === 'confirmed';
      });

    return [
      { label: 'User arrived (session recorded)', ok: visited },
      { label: 'Engaged (CTA, tool, or checkout)', ok: engaged },
      { label: 'Phone captured (valid India mobile)', ok: phoneSaved },
      { label: 'Checkout / funnel started', ok: checkoutStarted },
      { label: 'Paid order or confirmed booking', ok: paidOrBooked },
    ];
  }

  function renderLeadJourneyHtml(L) {
    var steps = leadJourneySteps(L);
    var items = steps
      .map(function (s) {
        var cls = s.ok ? 'lead-journey-step lead-journey-step--ok' : 'lead-journey-step lead-journey-step--no';
        var mark = s.ok ? '✓' : '○';
        return (
          '<div class="' +
          cls +
          '"><span class="lead-journey-mark" aria-hidden="true">' +
          esc(mark) +
          '</span><span class="lead-journey-label">' +
          esc(s.label) +
          '</span></div>'
        );
      })
      .join('');
    return (
      '<div class="lead-journey"><div class="lead-journey-title">Primary journey</div><div class="lead-journey-rail">' +
      items +
      '</div></div>'
    );
  }

  function renderLeadDetail(row) {
    var L = row || {};
    var shortId = (L.id || '').slice(0, 8).toUpperCase();

    var journey = renderLeadJourneyHtml(L);

    var attr =
      '<div class="lead-attribution">' +
      '<div class="lead-attribution-title">Attribution &amp; source</div>' +
      '<div class="lead-attribution-grid">' +
      kvRow('Referrer (first-touch preserved)', L.referrer) +
      kvRow('Document referrer', L.document_referrer) +
      kvRow('UTM source', L.utm_source) +
      kvRow('UTM medium', L.utm_medium) +
      kvRow('UTM campaign', L.utm_campaign) +
      kvRow('UTM content', L.utm_content) +
      kvRow('UTM term', L.utm_term) +
      kvRow('Landing path (latest)', L.landing_path) +
      kvRow('Source page (latest)', L.source_page) +
      '</div></div>';

    var summary =
      kvRow('Lead code', shortId || L.id, true) +
      kvRow('Session ID', L.session_id, true) +
      kvRow('Status', L.lead_status) +
      kvRow('Email', L.email) +
      kvRow('Name', L.name) +
      kvRow('Phone', L.phone) +
      kvRow('First seen', fmtTs(L.first_seen_at)) +
      kvRow('Last seen', fmtTs(L.last_seen_at)) +
      kvRow('Client language', L.client_language) +
      kvRow('Screen', (L.screen_width || '—') + ' × ' + (L.screen_height || '—')) +
      kvRow('User agent', L.user_agent, true) +
      kvRow('Converted order ID', L.converted_order_id, true);

    var ordersHtml = '';
    if (Array.isArray(L.orders) && L.orders.length) {
      var ob = L.orders
        .slice()
        .sort(function (a, b) {
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
        })
        .map(function (o) {
          return (
            '<div class="lead-order-card">' +
            '<div class="lead-order-line"><strong>' +
            esc(o.product_slug || 'order') +
            '</strong> · ' +
            esc(fmtMoneyPaise(o.amount_paise, o.currency)) +
            '</div>' +
            '<div class="lead-order-line detail-v--mono">' +
            esc(String(o.razorpay_order_id || '')) +
            '</div>' +
            '<div class="lead-order-meta">' +
            esc((o.payment_status || '') + ' · ' + (o.order_status || '') + ' · paid ' + fmtTs(o.paid_at)) +
            '</div></div>'
          );
        })
        .join('');
      ordersHtml = sectionHtml('Orders (paid)', '<div class="lead-order-list">' + ob + '</div>');
    } else {
      ordersHtml = sectionHtml('Orders (paid)', '<p class="detail-muted">No orders linked to this lead yet.</p>');
    }

    var bookHtml = '';
    if (Array.isArray(L.consultancy_bookings) && L.consultancy_bookings.length) {
      var bh = L.consultancy_bookings
        .slice()
        .sort(function (a, b) {
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
        })
        .map(function (b) {
          return (
            '<div class="lead-order-card">' +
            '<div class="lead-order-line"><strong>' +
            esc(b.plan_name || b.plan_code || 'Consultancy') +
            '</strong> · ' +
            esc(fmtMoneyPaise(b.amount_paise, b.currency)) +
            '</div>' +
            '<div class="lead-order-meta">' +
            esc(
              (b.payment_status || '') +
                ' · slot ' +
                fmtTs(b.slot_start) +
                ' → ' +
                fmtTs(b.slot_end)
            ) +
            '</div></div>'
          );
        })
        .join('');
      bookHtml = sectionHtml('Consultancy bookings', '<div class="lead-order-list">' + bh + '</div>');
    }

    var abandonHtml = '';
    if (Array.isArray(L.abandoned_checkouts) && L.abandoned_checkouts.length) {
      var ah = L.abandoned_checkouts
        .map(function (a) {
          return (
            '<div class="lead-order-card">' +
            '<div class="lead-order-line"><strong>' +
            esc(a.product_slug || 'checkout') +
            '</strong> · stage <span class="badge">' +
            esc(a.stage || '') +
            '</span></div>' +
            '<div class="lead-order-meta">' +
            esc('Last event ' + fmtTs(a.last_event_at) + (a.referrer ? ' · ref ' + a.referrer : '')) +
            '</div></div>'
          );
        })
        .join('');
      abandonHtml = sectionHtml('Checkout sessions (abandoned / in progress)', '<div class="lead-order-list">' + ah + '</div>');
    }

    var meta = L.meta && typeof L.meta === 'object' ? sectionHtml('Lead meta (JSON)', flatObjectKv(L.meta)) : '';

    // Timeline from lead_events, grouped by session in alternating rows.
    var timeline = '';
    if (Array.isArray(L.lead_events) && L.lead_events.length) {
      var sorted = L.lead_events.slice().sort(function (a, b) {
        return new Date(a.created_at || 0) - new Date(b.created_at || 0);
      });

      var grouped = {};
      var sessionOrder = [];
      sorted.forEach(function (ev) {
        var sid = String(ev.session_id || L.session_id || 'unknown');
        if (!grouped[sid]) {
          grouped[sid] = [];
          sessionOrder.push(sid);
        }
        grouped[sid].push(ev);
      });

      var rows = sessionOrder
        .map(function (sid, idx) {
          var events = grouped[sid] || [];
          var first = events[0] || {};
          var last = events[events.length - 1] || {};
          var rowCls = idx % 2 === 0 ? 'timeline-row' : 'timeline-row timeline-row--right';
          var cards = events
            .map(function (ev) {
              var when = fmtTs(ev.created_at);
              var primary = (ev.event_type || 'event') + ' · ' + (ev.event_name || ev.stage || '');
              var path = ev.path || '';
              var evRef = ev.referrer || '';
              var utm =
                [ev.utm_source, ev.utm_medium, ev.utm_campaign, ev.utm_content, ev.utm_term]
                  .filter(Boolean)
                  .join(' · ') || '';
              var metaLine = '';
              if (ev.meta && typeof ev.meta === 'object') {
                var mk = Object.keys(ev.meta);
                if (mk.length) {
                  try {
                    metaLine =
                      '<div class="timeline-event-meta">' + esc(JSON.stringify(ev.meta).slice(0, 420)) + '</div>';
                  } catch (e) {
                    metaLine = '';
                  }
                }
              }
              var card = '<article class="timeline-event-card">';
              card += '<div class="timeline-event-time">' + esc(when) + '</div>';
              card += '<div class="timeline-event-title">' + esc(primary) + '</div>';
              if (path) card += '<div class="timeline-event-path">' + esc(path) + '</div>';
              if (evRef) card += '<div class="timeline-event-utm">Ref: ' + esc(evRef) + '</div>';
              if (utm) card += '<div class="timeline-event-utm">UTM: ' + esc(utm) + '</div>';
              card += metaLine;
              card += '</article>';
              return card;
            })
            .join('');

          var sidShort = sid.length > 18 ? sid.slice(0, 18) + '…' : sid;
          var header = '<div class="timeline-session-head">';
          header += '<span class="timeline-session-chip">Session ' + esc(String(idx + 1)) + '</span>';
          header += '<span class="timeline-session-id" title="' + esc(sid) + '">' + esc(sidShort) + '</span>';
          header += '<span class="timeline-session-range">' + esc(fmtTs(first.created_at)) + ' → ' + esc(fmtTs(last.created_at)) + '</span>';
          header += '</div>';

          return '<section class="' + rowCls + '">' + header + '<div class="timeline-cards-row">' + cards + '</div></section>';
        })
        .join('');

      timeline = sectionHtml('Activity timeline (full log)', '<div class="timeline-wrap">' + rows + '</div>');
    }

    return (
      journey +
      attr +
      sectionHtml('Identity &amp; device', summary) +
      ordersHtml +
      bookHtml +
      abandonHtml +
      meta +
      timeline
    );
  }

  function renderAbandonedDetail(row) {
    var a = row || {};
    var lead = a.leads && typeof a.leads === 'object' ? a.leads : null;
    var block =
      kvRow('ID', a.id, true) +
      kvRow('Checkout session', a.checkout_session_id, true) +
      kvRow('Lead ID (FK)', a.lead_id, true) +
      kvRow('Stage', a.stage) +
      kvRow('Email', a.email) +
      kvRow('Name', a.name) +
      kvRow('Phone', a.phone) +
      kvRow('Product', a.product_slug) +
      kvRow('Razorpay order ID', a.razorpay_order_id, true) +
      kvRow('Amount', a.amount_paise != null ? fmtMoneyPaise(a.amount_paise, a.currency) : '—') +
      kvRow('UTM source', a.utm_source) +
      kvRow('UTM medium', a.utm_medium) +
      kvRow('UTM campaign', a.utm_campaign) +
      kvRow('Referrer', a.referrer) +
      kvRow('Landing path', a.landing_path) +
      kvRow('Last event', fmtTs(a.last_event_at)) +
      kvRow('Abandoned at', fmtTs(a.abandoned_at)) +
      kvRow('Converted order ID', a.converted_order_id, true) +
      kvRow('Converted at', fmtTs(a.converted_at)) +
      kvRow('Created', fmtTs(a.created_at)) +
      kvRow('Updated', fmtTs(a.updated_at));
    var html = sectionHtml('Abandoned checkout', block);
    if (lead) {
      html +=
        sectionHtml(
          'Linked lead',
          kvRow('Session', lead.session_id, true) +
            kvRow('UTM campaign', lead.utm_campaign) +
            kvRow('UTM source', lead.utm_source) +
            kvRow('UTM medium', lead.utm_medium) +
            kvRow('Landing', lead.landing_path)
        );
    }
    if (a.meta && typeof a.meta === 'object') {
      html += sectionHtml('Meta', flatObjectKv(a.meta));
    }
    return html;
  }

  function openDetailHtml(title, html) {
    if (detailTitle) detailTitle.textContent = title || 'Details';
    if (detailModalBody) detailModalBody.innerHTML = html || '<p style="color:var(--muted);">No data.</p>';
    if (detailModal) detailModal.classList.remove('hidden');
  }

  function closeDetail() {
    if (detailModal) detailModal.classList.add('hidden');
    if (detailModalBody) detailModalBody.innerHTML = '';
  }

  var detailClose = document.getElementById('detailModalClose');
  var detailBackdrop = document.getElementById('detailModalBackdrop');
  if (detailClose) detailClose.addEventListener('click', closeDetail);
  if (detailBackdrop) detailBackdrop.addEventListener('click', closeDetail);

  function bindExpand(btn, kind, row) {
    btn.addEventListener('click', function () {
      var html = '';
      var title = 'Details';
      if (kind === 'order') {
        title = 'Order details';
        openDetailHtml(title, renderOrderDetail(row) + '<p class="detail-muted">Loading pre-purchase log…</p>');
        if (!row.id) return;
        fetch('/api/admin/orders/' + encodeURIComponent(row.id) + '/pre-purchase-timeline', { headers: authHeaders() })
          .then(function (r) {
            return r.json();
          })
          .then(function (data) {
            openDetailHtml(title, renderOrderDetail(row) + renderPrePurchaseTimeline(data));
          })
          .catch(function () {
            openDetailHtml(title, renderOrderDetail(row) + renderPrePurchaseTimeline({ ok: false }));
          });
        return;
      } else if (kind === 'customer') {
        title = 'Customer details';
        html = renderCustomerDetail(row);
      } else if (kind === 'lead') {
        title = 'Lead details';
        html = renderLeadDetail(row);
      } else if (kind === 'abandoned') {
        title = 'Abandoned checkout details';
        html = renderAbandonedDetail(row);
      }
      openDetailHtml(title, html);
    });
  }

  function ordersFilterParams() {
    var p = new URLSearchParams();
    p.set('page', String(ordersPage));
    p.set('per_page', '10');
    var s = document.getElementById('ordersFilterSearch');
    if (s && s.value.trim()) p.set('search', s.value.trim());
    var os = document.getElementById('ordersFilterOrderStatus');
    if (os && os.value) p.set('order_status', os.value);
    var ac = document.getElementById('ordersFilterAcquisition');
    if (ac && ac.value) p.set('acquisition', ac.value);
    var df = document.getElementById('ordersFilterDateFrom');
    var dt = document.getElementById('ordersFilterDateTo');
    var dfi = df && df.value ? dtLocalToIso(df.value) : '';
    var dti = dt && dt.value ? dtLocalToIso(dt.value) : '';
    if (dfi) p.set('date_from', dfi);
    if (dti) p.set('date_to', dti);
    return p.toString();
  }

  function loadOrders() {
    var msg = document.getElementById('ordersMsg');
    var wrap = document.getElementById('ordersTableWrap');
    var tbody = document.getElementById('ordersTbody');
    if (!canAuth()) {
      setMsg(msg, 'Enter admin secret and click Connect.', true);
      if (wrap) wrap.hidden = true;
      return;
    }
    setMsg(msg, 'Loading…', false);
    fetch('/api/admin/orders?' + ordersFilterParams(), { headers: authHeaders() })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.j.ok) {
          setMsg(msg, (res.j && res.j.error) || 'Failed to load orders', true);
          if (wrap) wrap.hidden = true;
          return;
        }
        setMsg(msg, '', false);
        var rows = res.j.orders || [];
        var total = res.j.total != null ? res.j.total : rows.length;
        var perPage = res.j.perPage || 10;
        if (!tbody || !wrap) return;
        tbody.innerHTML = '';
        rows.forEach(function (row, idx) {
          var cust = row.customers || {};
          var lead = row.leads || {};
          var acq = row.lead_id
            ? '<span class="badge badge--ok">Lead</span>'
            : '<span class="badge">Direct</span>';
          var tr = document.createElement('tr');
          var st = String(row.order_status || 'new');
          tr.innerHTML =
            '<td>' +
            fmtTs(row.created_at) +
            '</td><td>' +
            fmtTs(row.paid_at) +
            '</td><td>' +
            fmtMoneyPaise(row.amount_paise, row.currency) +
            '</td><td>' +
            acq +
            '</td><td><span class="badge">' +
            esc(st) +
            '</span> <span class="badge badge--dim">' +
            esc(row.payment_status) +
            '</span></td><td>' +
            esc(cust.email) +
            '</td><td class="cell-clip">' +
            esc(lead.utm_campaign || lead.utm_source || '—') +
            '</td><td class="cell-mono cell-clip">' +
            esc(row.razorpay_order_id) +
            '</td><td><div class="order-status-row" data-order-status-cell="' +
            esc(row.id) +
            '"><select class="order-status-sel" data-oid="' +
            esc(row.id) +
            '">' +
            ['new', 'processing', 'delivered', 'cancelled']
              .map(function (x) {
                return (
                  '<option value="' +
                  esc(x) +
                  '"' +
                  (st === x ? ' selected' : '') +
                  '>' +
                  esc(x) +
                  '</option>'
                );
              })
              .join('') +
            '</select><button type="button" class="btn btn--small order-status-save" data-oid="' +
            esc(row.id) +
            '">Save</button></div></td><td><button type="button" class="btn btn--small btn--ghost" data-detail-order="' +
            idx +
            '">Expand</button></td>';
          tbody.appendChild(tr);
          var btn = tr.querySelector('[data-detail-order="' + idx + '"]');
          if (btn) bindExpand(btn, 'order', row);
          var saveBtn = tr.querySelector('.order-status-save');
          if (saveBtn) {
            saveBtn.addEventListener('click', function () {
              var sel = tr.querySelector('.order-status-sel');
              var v = sel ? sel.value : 'new';
              fetch('/api/admin/orders/' + encodeURIComponent(row.id), {
                method: 'PATCH',
                headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
                body: JSON.stringify({ order_status: v }),
              })
                .then(function (r) {
                  return r.json();
                })
                .then(function (j) {
                  if (!j.ok) {
                    setMsg(msg, j.error || 'Update failed', true);
                    return;
                  }
                  setMsg(msg, 'Status updated.', false);
                  loadOrders();
                })
                .catch(function () {
                  setMsg(msg, 'Update failed', true);
                });
            });
          }
        });
        wrap.hidden = rows.length === 0;
        if (rows.length === 0) setMsg(msg, 'No orders match filters.', false);
        setPagination('orders', ordersPage, perPage, total);
      })
      .catch(function () {
        setMsg(msg, 'Network error', true);
      });
  }

  function customersFilterParams() {
    var p = new URLSearchParams();
    p.set('page', String(customersPage));
    p.set('per_page', '10');
    var s = document.getElementById('customersFilterSearch');
    if (s && s.value.trim()) p.set('search', s.value.trim());
    var pay = document.getElementById('customersFilterPaying');
    if (pay && pay.value !== '') p.set('paying', pay.value);
    var df = document.getElementById('customersFilterDateFrom');
    var dt = document.getElementById('customersFilterDateTo');
    if (df && df.value) p.set('date_from', dtLocalToIso(df.value));
    if (dt && dt.value) p.set('date_to', dtLocalToIso(dt.value));
    return p.toString();
  }

  function loadCustomers() {
    var msg = document.getElementById('customersMsg');
    var wrap = document.getElementById('customersTableWrap');
    var tbody = document.getElementById('customersTbody');
    if (!canAuth()) {
      setMsg(msg, 'Enter admin secret and click Connect.', true);
      if (wrap) wrap.hidden = true;
      return;
    }
    setMsg(msg, 'Loading…', false);
    fetch('/api/admin/customers?' + customersFilterParams(), { headers: authHeaders() })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.j.ok) {
          setMsg(msg, (res.j && res.j.error) || 'Failed', true);
          if (wrap) wrap.hidden = true;
          return;
        }
        setMsg(msg, '', false);
        var rows = res.j.customers || [];
        var total = res.j.total != null ? res.j.total : rows.length;
        var perPage = res.j.perPage || 10;
        if (!tbody || !wrap) return;
        tbody.innerHTML = '';
        rows.forEach(function (row, idx) {
          var tr = document.createElement('tr');
          tr.innerHTML =
            '<td>' +
            fmtTs(row.created_at) +
            '</td><td>' +
            esc(row.email) +
            '</td><td>' +
            esc(row.name) +
            '</td><td>' +
            esc(row.phone) +
            '</td><td>' +
            (row.is_paying_customer ? '<span class="badge badge--ok">Yes</span>' : '<span class="badge">No</span>') +
            '</td><td>' +
            fmtTs(row.first_paid_at) +
            '</td><td>' +
            fmtMoneyPaise(row.total_spent_paise, 'INR') +
            '</td><td><button type="button" class="btn btn--small btn--ghost" data-detail-cu="' +
            idx +
            '">Expand</button></td>';
          tbody.appendChild(tr);
          var btn = tr.querySelector('[data-detail-cu="' + idx + '"]');
          if (btn) bindExpand(btn, 'customer', row);
        });
        wrap.hidden = rows.length === 0;
        if (rows.length === 0) setMsg(msg, 'No customers match.', false);
        setPagination('customers', customersPage, perPage, total);
      })
      .catch(function () {
        setMsg(msg, 'Network error', true);
      });
  }

  function leadsFilterParams() {
    var p = new URLSearchParams();
    p.set('page', String(leadsPage));
    p.set('per_page', '10');
    var s = document.getElementById('leadsFilterSearch');
    if (s && s.value.trim()) p.set('search', s.value.trim());
    var u1 = document.getElementById('leadsFilterUtmSource');
    if (u1 && u1.value.trim()) p.set('utm_source', u1.value.trim());
    var u2 = document.getElementById('leadsFilterUtmMedium');
    if (u2 && u2.value.trim()) p.set('utm_medium', u2.value.trim());
    var u3 = document.getElementById('leadsFilterUtmCampaign');
    if (u3 && u3.value.trim()) p.set('utm_campaign', u3.value.trim());
    var ls = document.getElementById('leadsFilterLeadStatus');
    if (ls && ls.value.trim()) p.set('lead_status', ls.value.trim());
    var cv = document.getElementById('leadsFilterConverted');
    if (cv && cv.value) p.set('converted', cv.value);
    var df = document.getElementById('leadsFilterDateField');
    if (df && df.value) p.set('date_field', df.value);
    var dfrom = document.getElementById('leadsFilterDateFrom');
    var dto = document.getElementById('leadsFilterDateTo');
    if (dfrom && dfrom.value) p.set('date_from', dtLocalToIso(dfrom.value));
    if (dto && dto.value) p.set('date_to', dtLocalToIso(dto.value));
    return p.toString();
  }

  function loadLeads() {
    var msg = document.getElementById('leadsMsg');
    var wrap = document.getElementById('leadsTableWrap');
    var tbody = document.getElementById('leadsTbody');
    if (!canAuth()) {
      setMsg(msg, 'Enter admin secret and click Connect.', true);
      if (wrap) wrap.hidden = true;
      return;
    }
    setMsg(msg, 'Loading…', false);
    fetch('/api/admin/leads?' + leadsFilterParams(), { headers: authHeaders() })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.j.ok) {
          setMsg(msg, (res.j && res.j.error) || 'Failed', true);
          if (wrap) wrap.hidden = true;
          return;
        }
        setMsg(msg, '', false);
        var rows = res.j.leads || [];
        var total = res.j.total != null ? res.j.total : rows.length;
        var perPage = res.j.perPage || 10;
        if (!tbody || !wrap) return;
        tbody.innerHTML = '';
        rows.forEach(function (row, idx) {
          var tr = document.createElement('tr');
          var code = (row.id || '').slice(0, 8).toUpperCase();
          var utmSm = [row.utm_source, row.utm_medium].filter(Boolean).join(' / ') || '—';
          tr.innerHTML =
            '<td>' +
            fmtTs(row.last_seen_at) +
            '</td><td class="cell-mono cell-clip">' +
            esc(code || row.session_id) +
            '</td><td>' +
            esc(row.email) +
            '</td><td>' +
            esc(row.name) +
            '</td><td class="cell-clip">' +
            esc(utmSm) +
            '</td><td class="cell-clip">' +
            esc(row.utm_campaign) +
            '</td><td class="cell-clip">' +
            esc(row.landing_path) +
            '</td><td class="cell-clip">' +
            esc(row.referrer) +
            '</td><td>' +
            esc(row.lead_status) +
            '</td><td>' +
            '<button type="button" class="btn btn--small btn--ghost" data-detail-lead="' +
            idx +
            '">Expand</button> ' +
            '<button type="button" class="btn btn--small btn--ghost" data-delete-lead="' +
            idx +
            '">Delete</button>' +
            '</td>';
          tbody.appendChild(tr);
          var btn = tr.querySelector('[data-detail-lead="' + idx + '"]');
          if (btn) bindExpand(btn, 'lead', row);
          var del = tr.querySelector('[data-delete-lead="' + idx + '"]');
          if (del) {
            del.addEventListener('click', function () {
              if (!window.confirm('Delete this lead profile? This cannot be undone.')) return;
              fetch('/api/admin/leads/' + encodeURIComponent(row.id), {
                method: 'DELETE',
                headers: authHeaders(),
              })
                .then(function (r) {
                  return r.json().catch(function () {
                    return { ok: r.ok };
                  });
                })
                .then(function (j) {
                  if (!j.ok) {
                    setMsg(msg, j.error || 'Delete failed', true);
                    return;
                  }
                  loadLeads();
                })
                .catch(function () {
                  setMsg(msg, 'Delete failed', true);
                });
            });
          }
        });
        wrap.hidden = rows.length === 0;
        if (rows.length === 0) setMsg(msg, 'No leads match filters.', false);
        setPagination('leads', leadsPage, perPage, total);
      })
      .catch(function () {
        setMsg(msg, 'Network error', true);
      });
  }

  function abandonedFilterParams() {
    var p = new URLSearchParams();
    p.set('page', String(abandonedPage));
    p.set('per_page', '10');
    var s = document.getElementById('abandonedFilterSearch');
    if (s && s.value.trim()) p.set('search', s.value.trim());
    var st = document.getElementById('abandonedFilterStage');
    if (st && st.value.trim()) p.set('stage', st.value.trim());
    var u = document.getElementById('abandonedFilterUtmCampaign');
    if (u && u.value.trim()) p.set('utm_campaign', u.value.trim());
    var df = document.getElementById('abandonedFilterDateFrom');
    var dt = document.getElementById('abandonedFilterDateTo');
    if (df && df.value) p.set('date_from', dtLocalToIso(df.value));
    if (dt && dt.value) p.set('date_to', dtLocalToIso(dt.value));
    return p.toString();
  }

  function loadAbandoned() {
    var msg = document.getElementById('abandonedMsg');
    var wrap = document.getElementById('abandonedTableWrap');
    var tbody = document.getElementById('abandonedTbody');
    if (!canAuth()) {
      setMsg(msg, 'Enter admin secret and click Connect.', true);
      if (wrap) wrap.hidden = true;
      return;
    }
    setMsg(msg, 'Loading…', false);
    fetch('/api/admin/abandoned-checkouts?' + abandonedFilterParams(), { headers: authHeaders() })
      .then(function (r) {
        return r.json().then(function (j) {
          return { ok: r.ok, j: j };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.j.ok) {
          setMsg(msg, (res.j && res.j.error) || 'Failed', true);
          if (wrap) wrap.hidden = true;
          return;
        }
        setMsg(msg, '', false);
        var rows = res.j.abandonedCheckouts || [];
        var total = res.j.total != null ? res.j.total : rows.length;
        var perPage = res.j.perPage || 10;
        if (!tbody || !wrap) return;
        tbody.innerHTML = '';
        rows.forEach(function (row, idx) {
          var tr = document.createElement('tr');
          var conv = row.converted_order_id
            ? '<span class="badge badge--ok">Yes</span>'
            : '<span class="badge">—</span>';
          tr.innerHTML =
            '<td>' +
            fmtTs(row.last_event_at) +
            '</td><td><span class="badge">' +
            esc(row.stage) +
            '</span></td><td class="cell-mono cell-clip">' +
            esc(row.checkout_session_id) +
            '</td><td>' +
            esc(row.email) +
            '</td><td class="cell-mono cell-clip">' +
            esc(row.razorpay_order_id) +
            '</td><td class="cell-clip">' +
            esc(row.utm_campaign) +
            '</td><td>' +
            fmtTs(row.abandoned_at) +
            '</td><td>' +
            conv +
            '</td><td><button type="button" class="btn btn--small btn--ghost" data-detail-ab="' +
            idx +
            '">Expand</button></td>';
          tbody.appendChild(tr);
          var btn = tr.querySelector('[data-detail-ab="' + idx + '"]');
          if (btn) bindExpand(btn, 'abandoned', row);
        });
        wrap.hidden = rows.length === 0;
        if (rows.length === 0) setMsg(msg, 'No rows match filters.', false);
        setPagination('abandoned', abandonedPage, perPage, total);
      })
      .catch(function () {
        setMsg(msg, 'Network error', true);
      });
  }

  function loadDashboardSummary() {
    var grid = document.getElementById('dashSummaryGrid');
    var apiCard = document.getElementById('dashApiSummary');
    var analyticsGrid = document.getElementById('analyticsGrid');
    var dashCard = document.getElementById('dashSummary');
    var hint = document.getElementById('analyticsHint');
    var rangeHint = document.getElementById('dashRangeHint');
    if (!canAuth()) {
      if (dashCard) dashCard.hidden = true;
      if (apiCard) apiCard.hidden = true;
      var snapCard0 = document.getElementById('dashSnapshotsCard');
      if (snapCard0) snapCard0.hidden = true;
      return;
    }
    if (dashCard) dashCard.hidden = false;
    if (apiCard) apiCard.hidden = false;
    updateDashChipActive();
    if (analyticsGrid) analyticsGrid.innerHTML = '<p class="detail-muted">Loading analytics…</p>';
    if (hint) hint.textContent = 'Metrics use first-seen / paid timestamps in the selected window (IST day boundaries for presets).';
    if (rangeHint) rangeHint.textContent = '';

    fetch('/api/admin/analytics?' + buildAnalyticsQuery(), { headers: authHeaders() })
      .then(function (r) {
        return r.json();
      })
      .then(function (a) {
        if (!a || !a.ok || !analyticsGrid) return;
        var t = a.period || a.today || {};
        var al = a.allTime || {};
        var pr = a.preset || '';
        if (rangeHint && a.periodStart && a.periodEnd) {
          rangeHint.textContent =
            'Window: ' +
            fmtTs(a.periodStart) +
            ' → ' +
            fmtTs(a.periodEnd) +
            (pr ? ' · preset: ' + pr : '');
        }
        var tiles = [
          { label: 'Leads collected (period)', value: t.leadsCollected, sub: 'first_seen in window' },
          { label: 'Converted (same cohort)', value: t.leadsConverted, sub: 'Has converted_order_id' },
          { label: 'Lead → order %', value: (t.leadToOrderConversionPercent != null ? t.leadToOrderConversionPercent + '%' : '—'), sub: 'Of leads collected in window' },
          { label: 'Paid orders (period)', value: t.ordersPaid, sub: 'Revenue ₹' + (t.revenueInr != null ? t.revenueInr.toFixed(2) : '—') },
          { label: 'From lead tracking', value: t.ordersAttributedToLead, sub: 'Orders with lead_id' },
          { label: 'Direct purchases', value: t.ordersDirectPurchase, sub: 'No lead_id on order' },
          { label: 'All-time orders', value: al.orders, sub: '—' },
          { label: 'All-time leads', value: al.leads, sub: '—' },
          { label: 'Customers', value: al.customers, sub: '—' },
        ];
        analyticsGrid.innerHTML = '';
        tiles.forEach(function (x) {
          var d = document.createElement('div');
          d.className = 'analytics-tile';
          d.innerHTML =
            '<div class="analytics-tile-label">' +
            esc(x.label) +
            '</div><div class="analytics-tile-value">' +
            esc(String(x.value != null ? x.value : '—')) +
            '</div><div class="analytics-tile-sub">' +
            esc(x.sub || '') +
            '</div>';
          analyticsGrid.appendChild(d);
        });
        loadSnapshotsList();
      })
      .catch(function () {
        if (analyticsGrid) analyticsGrid.innerHTML = '<p class="detail-muted">Analytics unavailable.</p>';
      });

    if (!grid) return;
    grid.textContent = 'Loading…';
    Promise.all([
      fetch('/api/admin/orders?page=1&per_page=1', { headers: authHeaders() }).then(function (r) {
        return r.json();
      }),
      fetch('/api/admin/customers?page=1&per_page=1', { headers: authHeaders() }).then(function (r) {
        return r.json();
      }),
      fetch('/api/admin/leads?page=1&per_page=1', { headers: authHeaders() }).then(function (r) {
        return r.json();
      }),
      fetch('/api/admin/abandoned-checkouts?page=1&per_page=1', { headers: authHeaders() }).then(function (r) {
        return r.json();
      }),
    ])
      .then(function (results) {
        var parts = [
          { label: 'Orders API', ok: results[0] && results[0].ok },
          { label: 'Customers API', ok: results[1] && results[1].ok },
          { label: 'Leads API', ok: results[2] && results[2].ok },
          { label: 'Abandoned API', ok: results[3] && results[3].ok },
        ];
        grid.innerHTML = '';
        parts.forEach(function (p) {
          var div = document.createElement('div');
          div.className = 'dash-pill';
          div.innerHTML =
            '<span class="dash-pill-label">' +
            esc(p.label) +
            '</span> ' +
            (p.ok ? '<span class="badge badge--ok">OK</span>' : '<span class="badge badge--bad">Error</span>');
          grid.appendChild(div);
        });
      })
      .catch(function () {
        grid.textContent = 'Could not reach admin APIs.';
      });
  }

  function loadCurrentPanel() {
    switch (currentPanel) {
      case 'orders':
        loadOrders();
        break;
      case 'customers':
        loadCustomers();
        break;
      case 'leads':
        loadLeads();
        break;
      case 'abandoned':
        loadAbandoned();
        break;
      case 'dashboard':
        loadDashboardSummary();
        break;
      default:
        break;
    }
  }

  function wireFilters() {
    var main = document.querySelector('main.main');
    if (main) {
      main.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;

        var dashChip = t.closest('button[data-dash-preset]');
        if (dashChip && dashChip.getAttribute('data-dash-preset')) {
          e.preventDefault();
          dashPreset = dashChip.getAttribute('data-dash-preset');
          var dFrom = document.getElementById('dashDateFrom');
          var dTo = document.getElementById('dashDateTo');
          if (dFrom) dFrom.value = '';
          if (dTo) dTo.value = '';
          updateDashChipActive();
          loadDashboardSummary();
          return;
        }

        var dateChip = t.closest('button[data-date-panel]');
        if (dateChip && dateChip.getAttribute('data-date-panel') && dateChip.getAttribute('data-date-preset')) {
          e.preventDefault();
          applyDatePresetForPanel(dateChip.getAttribute('data-date-panel'), dateChip.getAttribute('data-date-preset'));
          return;
        }

        var btn = t.closest('button');
        if (!btn || !btn.id) return;
        var bid = btn.id;

        if (bid === 'dashAnalyticsApply') {
          e.preventDefault();
          document.querySelectorAll('[data-dash-preset]').forEach(function (b) {
            b.classList.remove('filter-chip--active');
          });
          loadDashboardSummary();
          return;
        }
        if (bid === 'dashSaveSnapshot') {
          e.preventDefault();
          if (!canAuth()) return;
          var snapBody = {};
          var sdf = document.getElementById('dashDateFrom');
          var sdt = document.getElementById('dashDateTo');
          if (sdf && sdt && sdf.value && sdt.value) {
            snapBody.date_from = dtLocalToIso(sdf.value);
            snapBody.date_to = dtLocalToIso(sdt.value);
          } else {
            snapBody.preset = dashPreset || 'today';
          }
          fetch('/api/admin/analytics/snapshot', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
            body: JSON.stringify(snapBody),
          })
            .then(function (r) {
              return r.json();
            })
            .then(function (j) {
              if (j && j.ok) loadSnapshotsList();
            })
            .catch(function () {});
          return;
        }

        if (bid === 'ordersFilterApply') {
          e.preventDefault();
          ordersPage = 1;
          loadOrders();
          return;
        }
        if (bid === 'ordersFilterReset') {
          e.preventDefault();
          ['ordersFilterSearch', 'ordersFilterDateFrom', 'ordersFilterDateTo'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.value = '';
          });
          var os = document.getElementById('ordersFilterOrderStatus');
          if (os) os.value = '';
          var ac = document.getElementById('ordersFilterAcquisition');
          if (ac) ac.value = '';
          ordersPage = 1;
          loadOrders();
          return;
        }
        if (bid === 'customersFilterApply') {
          e.preventDefault();
          customersPage = 1;
          loadCustomers();
          return;
        }
        if (bid === 'customersFilterReset') {
          e.preventDefault();
          var s = document.getElementById('customersFilterSearch');
          if (s) s.value = '';
          var cdf = document.getElementById('customersFilterDateFrom');
          var cdt = document.getElementById('customersFilterDateTo');
          if (cdf) cdf.value = '';
          if (cdt) cdt.value = '';
          var pay = document.getElementById('customersFilterPaying');
          if (pay) pay.value = '1';
          customersPage = 1;
          loadCustomers();
          return;
        }
        if (bid === 'leadsFilterApply') {
          e.preventDefault();
          leadsPage = 1;
          loadLeads();
          return;
        }
        if (bid === 'leadsFilterReset') {
          e.preventDefault();
          [
            'leadsFilterSearch',
            'leadsFilterUtmSource',
            'leadsFilterUtmMedium',
            'leadsFilterUtmCampaign',
            'leadsFilterLeadStatus',
            'leadsFilterDateFrom',
            'leadsFilterDateTo',
          ].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.value = '';
          });
          var cv = document.getElementById('leadsFilterConverted');
          if (cv) cv.value = '';
          var ldf = document.getElementById('leadsFilterDateField');
          if (ldf) ldf.value = 'last_seen';
          leadsPage = 1;
          loadLeads();
          return;
        }
        if (bid === 'abandonedFilterApply') {
          e.preventDefault();
          abandonedPage = 1;
          loadAbandoned();
          return;
        }
        if (bid === 'abandonedFilterReset') {
          e.preventDefault();
          ['abandonedFilterSearch', 'abandonedFilterStage', 'abandonedFilterUtmCampaign', 'abandonedFilterDateFrom', 'abandonedFilterDateTo'].forEach(
            function (id) {
              var el = document.getElementById(id);
              if (el) el.value = '';
            }
          );
          abandonedPage = 1;
          loadAbandoned();
        }
      });
    }

    [['ordersPagePrev', -1], ['ordersPageNext', 1]].forEach(function (x) {
      var el = document.getElementById(x[0]);
      if (el)
        el.addEventListener('click', function () {
          ordersPage = Math.max(1, ordersPage + x[1]);
          loadOrders();
        });
    });
    [['customersPagePrev', -1], ['customersPageNext', 1]].forEach(function (x) {
      var el = document.getElementById(x[0]);
      if (el)
        el.addEventListener('click', function () {
          customersPage = Math.max(1, customersPage + x[1]);
          loadCustomers();
        });
    });
    [['leadsPagePrev', -1], ['leadsPageNext', 1]].forEach(function (x) {
      var el = document.getElementById(x[0]);
      if (el)
        el.addEventListener('click', function () {
          leadsPage = Math.max(1, leadsPage + x[1]);
          loadLeads();
        });
    });
    [['abandonedPagePrev', -1], ['abandonedPageNext', 1]].forEach(function (x) {
      var el = document.getElementById(x[0]);
      if (el)
        el.addEventListener('click', function () {
          abandonedPage = Math.max(1, abandonedPage + x[1]);
          loadAbandoned();
        });
    });
  }
  wireFilters();

  (function wireDashDateInputs() {
    var ddf = document.getElementById('dashDateFrom');
    var ddt = document.getElementById('dashDateTo');
    function onDashDateInput() {
      document.querySelectorAll('[data-dash-preset]').forEach(function (b) {
        b.classList.remove('filter-chip--active');
      });
    }
    if (ddf) ddf.addEventListener('input', onDashDateInput);
    if (ddt) ddt.addEventListener('input', onDashDateInput);
  })();

  fetch('/api/health')
    .then(function (r) {
      return r.json();
    })
    .then(function (data) {
      var pill = document.getElementById('envPill');
      if (pill) pill.textContent = data.ok ? 'API OK' : 'Error';

      var ok = document.getElementById('healthOk');
      if (ok) ok.textContent = data.ok ? 'OK' : 'Error';

      var mode = document.getElementById('healthMode');
      if (mode) mode.textContent = '/api/health';

      var sb = document.getElementById('sbUrl');
      if (sb) {
        sb.textContent =
          data.supabase && data.supabase.url ? 'Connected' : 'Not in .env';
      }

      var sch = document.getElementById('schemaState');
      if (sch) sch.textContent = (data.supabase && data.supabase.schema) || 'v2';

      var odb = document.getElementById('ordersDbState');
      if (odb) odb.textContent = data.ordersDb ? 'Ready' : 'Need service role';

      var adm = document.getElementById('adminApiState');
      if (adm) adm.textContent = data.adminApi ? 'On' : 'Off';

      serverAdminApiEnabled = Boolean(data.adminApi);
      updateAdminPill();
    })
    .catch(function () {
      var pill = document.getElementById('envPill');
      if (pill) pill.textContent = 'API unreachable';
      var ok = document.getElementById('healthOk');
      if (ok) ok.textContent = '—';
    });

  function initAdminAuth() {
    if (!getSecret()) {
      updateAdminPill();
      updateDisconnectBtn();
      return;
    }
    var pill = document.getElementById('adminConnPill');
    if (pill) pill.dataset.checking = '1';
    updateAdminPill();
    var s = getSecret();
    verifyAdmin(s).then(function (res) {
      if (pill) delete pill.dataset.checking;
      applyVerifyResult(res, s);
      if (canAuth()) loadCurrentPanel();
    });
  }

  initAdminAuth();
})();
