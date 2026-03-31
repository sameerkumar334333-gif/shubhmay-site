/**
 * One-time splice: replace Supabase+Instamojo block in lp/kundli-checkout.html with Razorpay flow.
 * Run: node scripts/apply-checkout-razorpay.js
 */
const fs = require('fs');
const path = require('path');

const htmlPath = path.join(__dirname, '..', 'public', 'lp', 'kundli-checkout.html');
let s = fs.readFileSync(htmlPath, 'utf8');

const startMark = '    <script>\n        (function () {\n            var SUPABASE_URL = ';
const start = s.indexOf(startMark);
const endMark = '\n        })();\n    </script>\n</body>';
const end = s.indexOf(endMark, start);
if (start < 0 || end < 0) {
  console.error('Markers not found; file may already be patched.');
  process.exit(1);
}

const replacement = `    <script>
        (function () {
            var form = document.getElementById('checkout-form');
            var payBtn = document.getElementById('pay-btn');
            var nameEl = document.getElementById('name');
            var emailEl = document.getElementById('email');
            var phoneEl = document.getElementById('phone');
            var dobEl = document.getElementById('dob');
            var tobEl = document.getElementById('tob');
            var birthPlaceEl = document.getElementById('birth_place');
            var languageEl = document.getElementById('language');
            var couponEl = document.getElementById('coupon');
            var couponApplyBtn = document.getElementById('coupon-apply-btn');
            var couponStatusEl = document.getElementById('coupon-status');
            var nameError = document.getElementById('name-error');
            var emailError = document.getElementById('email-error');
            var phoneError = document.getElementById('phone-error');
            var dobError = document.getElementById('dob-error');
            var tobError = document.getElementById('tob-error');
            var birthPlaceError = document.getElementById('birth_place-error');

            var BASE_PRICE = 499;
            var currentPrice = BASE_PRICE;
            var stickyPriceEl = document.getElementById('sticky-price');
            var offerPriceEl = document.getElementById('offer-price');
            var totalPriceEl = document.getElementById('total-price');
            var rzSuccess = document.getElementById('rz-success');
            var rzPayId = document.getElementById('rz-pay-id');

            function updatePriceDisplay(amount) {
                currentPrice = amount;
                var displayValue = String(Math.round(amount));
                if (stickyPriceEl) stickyPriceEl.textContent = displayValue;
                if (offerPriceEl) offerPriceEl.textContent = displayValue;
                if (totalPriceEl) totalPriceEl.textContent = displayValue;
            }

            fetch('/api/checkout/kundli/config')
                .then(function (r) { return r.json(); })
                .then(function (cfg) {
                    if (cfg.amountRupees != null) {
                        BASE_PRICE = Number(cfg.amountRupees);
                        updatePriceDisplay(BASE_PRICE);
                    }
                    if (!cfg.razorpayReady && couponStatusEl) {
                        couponStatusEl.textContent = 'Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server .env to enable payment.';
                    }
                })
                .catch(function () {});

            function showError(el, msg) {
                el.textContent = msg || '';
                el.hidden = !msg;
            }

            function validate() {
                var ok = true;
                if (!nameEl.value.trim()) {
                    showError(nameError, 'Please enter your name');
                    ok = false;
                } else showError(nameError, '');
                if (!emailEl.value.trim()) {
                    showError(emailError, 'Please enter your email');
                    ok = false;
                } else showError(emailError, '');
                var phone = (phoneEl.value || '').replace(/\\D/g, '');
                if (phone.length < 10) {
                    showError(phoneError, 'Enter a valid phone number');
                    ok = false;
                } else showError(phoneError, '');
                if (!dobEl.value) {
                    showError(dobError, 'Please select your date of birth');
                    ok = false;
                } else showError(dobError, '');
                if (!tobEl.value) {
                    showError(tobError, 'Please select your time of birth');
                    ok = false;
                } else showError(tobError, '');
                if (!birthPlaceEl.value.trim()) {
                    showError(birthPlaceError, 'Please enter your birth place');
                    ok = false;
                } else showError(birthPlaceError, '');
                return ok;
            }

            if (couponApplyBtn) {
                couponApplyBtn.addEventListener('click', function () {
                    if (!couponStatusEl) return;
                    var raw = (couponEl && couponEl.value || '').trim();
                    if (!raw) {
                        couponStatusEl.textContent = '';
                        updatePriceDisplay(BASE_PRICE);
                        return;
                    }
                    couponStatusEl.textContent =
                        'Coupon discounts will use server pricing soon. Paying full amount for now (₹' +
                        Math.round(BASE_PRICE) +
                        ').';
                });
            }

            form.addEventListener('submit', function (e) {
                e.preventDefault();
                if (!validate()) return;
                if (typeof Razorpay === 'undefined') {
                    alert('Razorpay could not load. Check your connection and try again.');
                    return;
                }
                payBtn.disabled = true;
                payBtn.textContent = 'Starting payment…';

                var payload = {
                    name: nameEl.value.trim(),
                    email: emailEl.value.trim(),
                    phone: phoneEl.value.replace(/\\s/g, ''),
                    dob: dobEl.value,
                    tob: tobEl.value,
                    birth_place: birthPlaceEl.value.trim(),
                    language: languageEl.value,
                    coupon: couponEl && couponEl.value ? couponEl.value.trim() : ''
                };

                fetch('/api/checkout/kundli/order', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                })
                    .then(function (r) {
                        return r.json().then(function (j) {
                            return { ok: r.ok, j: j };
                        });
                    })
                    .then(function (res) {
                        if (!res.ok || !res.j.ok) {
                            throw new Error(res.j.error || 'Could not create order');
                        }
                        var j = res.j;
                        var options = {
                            key: j.keyId,
                            order_id: j.orderId,
                            name: 'ShubhMay',
                            description: 'Personalized Premium Kundli Report',
                            prefill: j.prefill || {},
                            handler: function (response) {
                                payBtn.textContent = 'Verifying…';
                                fetch('/api/checkout/kundli/verify', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        razorpay_order_id: response.razorpay_order_id,
                                        razorpay_payment_id: response.razorpay_payment_id,
                                        razorpay_signature: response.razorpay_signature
                                    })
                                })
                                    .then(function (r) {
                                        return r.json().then(function (x) {
                                            return { ok: r.ok, x: x };
                                        });
                                    })
                                    .then(function (vr) {
                                        if (!vr.ok || !vr.x.ok) {
                                            throw new Error((vr.x && vr.x.error) || 'Verification failed');
                                        }
                                        form.style.display = 'none';
                                        if (rzSuccess) {
                                            rzSuccess.style.display = 'block';
                                            if (rzPayId) {
                                                rzPayId.textContent =
                                                    'Payment ID: ' + (response.razorpay_payment_id || '');
                                            }
                                        }
                                        payBtn.style.display = 'none';
                                    })
                                    .catch(function (err) {
                                        alert(err.message || 'Verification failed');
                                        payBtn.disabled = false;
                                        payBtn.textContent = 'Pay Now';
                                    });
                            },
                            modal: {
                                ondismiss: function () {
                                    payBtn.disabled = false;
                                    payBtn.textContent = 'Pay Now';
                                }
                            },
                            theme: { color: '#c7a962' }
                        };
                        var rz = new Razorpay(options);
                        rz.open();
                        payBtn.disabled = false;
                        payBtn.textContent = 'Pay Now';
                    })
                    .catch(function (err) {
                        alert(err.message || 'Payment could not start');
                        payBtn.disabled = false;
                        payBtn.textContent = 'Pay Now';
                    });
            });

            var timerEl = document.getElementById('timer-text');
            if (timerEl) {
                var remaining = 10 * 60;
                setInterval(function () {
                    if (remaining <= 0) {
                        timerEl.textContent = '00:00';
                        return;
                    }
                    remaining--;
                    var m = String(Math.floor(remaining / 60)).padStart(2, '0');
                    var s = String(remaining % 60).padStart(2, '0');
                    timerEl.textContent = m + ':' + s;
                }, 1000);
            }
        })();
    </script>
</body>`;

s = s.slice(0, start) + replacement + s.slice(end + endMark.length);
fs.writeFileSync(htmlPath, s);
console.log('Patched', htmlPath);
