/**
 * JobReady AI — Usage & Payment Module
 * Daily limits, guest tracking, upgrade modals, Razorpay payments.
 *
 * Fixes:
 * - unused toolName variable removed
 * - payment button locked during Razorpay modal (prevents double charge)
 * - JWT token sent with verify-payment for server-side auth
 * - toast style injected once via CSS class not repeated style tags
 */

'use strict';

// ── Check & Gate ───────────────────────────────────────────
async function checkUsage(tool) {
  try {
    const result = await JR.Usage.canUse(
      window._jrUser?.id || null,
      tool,
      window._jrIsPro
    );

    if (!result.allowed) {
      window._jrUser ? showUpgradeModal(tool) : showGuestLimitModal();
      return false;
    }

    // Warn when only 1 free use remains
    if (!window._jrIsPro && result.remaining === 1) {
      showToast('⚡ Last free use today. Upgrade for unlimited →', 'warning', 5000);
    }

    return true;
  } catch (err) {
    console.warn('[usage] checkUsage error:', err.message);
    // Fail open — let the user continue if we can't check
    return true;
  }
}

// ── Record ─────────────────────────────────────────────────
async function recordUsage(tool) {
  try {
    if (window._jrUser) {
      await JR.Usage.logUsage(window._jrUser.id, tool);
    } else {
      JR.Usage.incrementGuestCount(tool);
    }
    if (typeof updateUsageCounters === 'function') updateUsageCounters();
  } catch (err) {
    console.warn('[usage] recordUsage error:', err.message);
  }
}

// ── Guest Limit Modal ──────────────────────────────────────
function showGuestLimitModal() {
  let modal = document.getElementById('guestLimitModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'guestLimitModal';
    modal.className = 'modal-overlay';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'guestLimitTitle');
    modal.innerHTML = `
      <div class="modal-box">
        <button class="modal-close" onclick="closeGuestLimitModal()" aria-label="Close">✕</button>
        <div class="modal-icon" aria-hidden="true">🚀</div>
        <h3 id="guestLimitTitle">You're on a roll!</h3>
        <p>Create a free account to unlock <strong>3 ATS scans + 2 resume builds</strong> every single day.</p>
        <button class="btn-modal-primary" onclick="closeGuestLimitModal();openAuthModal('signup')">
          Create Free Account
        </button>
        <button class="btn-modal-secondary" onclick="closeGuestLimitModal();openAuthModal('login')">
          Log In
        </button>
      </div>`;
    document.body.appendChild(modal);
  }
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeGuestLimitModal() {
  const modal = document.getElementById('guestLimitModal');
  if (modal) {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }
}

// ── Upgrade Modal ──────────────────────────────────────────
function showUpgradeModal(tool) {
  const resetIn   = JR.Usage.formatCountdown(JR.Usage.getMsUntilMidnightIST());
  const toolLabel = tool === 'ats_scorer' ? 'ATS resume scans' : 'resume builds';

  // Remove any existing upgrade modal
  document.getElementById('upgradeModal')?.remove();

  const el = document.createElement('div');
  el.id = 'upgradeModal';
  el.className = 'modal-overlay open';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'upgradeLimitTitle');
  el.setAttribute('aria-hidden', 'false');
  el.innerHTML = `
    <div class="modal-box">
      <button class="modal-close" onclick="closeUpgradeModal()" aria-label="Close">✕</button>
      <div class="modal-icon" aria-hidden="true">🎯</div>
      <h3 id="upgradeLimitTitle">Daily Limit Reached</h3>
      <p>You've used all your free <strong>${toolLabel}</strong> for today.</p>
      <div class="reset-timer" aria-live="polite">🕐 Resets in <strong>${resetIn}</strong></div>
      <button class="btn-modal-primary" onclick="closeUpgradeModal();openPaymentModal()">
        Upgrade to Pro — ₹99/month
      </button>
      <button class="btn-modal-secondary" onclick="closeUpgradeModal()">
        Come back tomorrow (Free)
      </button>
    </div>`;
  document.body.appendChild(el);
}

function closeUpgradeModal() {
  const modal = document.getElementById('upgradeModal');
  if (modal) {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }
}

// ── Payment Modal ──────────────────────────────────────────
function openPaymentModal() {
  if (!window._jrUser) {
    sessionStorage.setItem('jrai_intent', 'upgrade');
    openAuthModal('signup');
    return;
  }
  const modal = document.getElementById('paymentModal');
  if (modal) {
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }
}

function closePaymentModal() {
  const modal = document.getElementById('paymentModal');
  if (modal) {
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    // Reset button state
    const btn = document.getElementById('payNowBtn');
    if (btn) { btn.disabled = false; btn.textContent = 'Pay ₹99 →'; }
  }
}

let _rzpInstance = null; // track open Razorpay instance

async function initiatePayment() {
  const user = window._jrUser;
  if (!user) { openAuthModal('signup'); return; }

  const btn = document.getElementById('payNowBtn');
  if (btn?.disabled) return; // prevent double-click
  if (btn) { btn.disabled = true; btn.textContent = 'Creating order...'; }

  try {
    const res = await fetch('/.netlify/functions/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plan: 'pro_monthly' })
    });

    const order = await res.json();
    if (!res.ok || !order.order_id) {
      throw new Error(order.error || 'Order creation failed');
    }

    if (btn) btn.textContent = 'Opening payment...';

    const options = {
      key: order.key_id,
      amount: order.amount,
      currency: order.currency,
      name: 'JobReady AI',
      description: 'Pro Monthly Plan',
      order_id: order.order_id,
      prefill: {
        email: user.email,
        name:  window._jrProfile?.full_name || ''
      },
      theme: { color: '#3B82F6' },
      modal: {
        ondismiss: () => {
          // User closed Razorpay without paying — re-enable button
          _rzpInstance = null;
          if (btn) { btn.disabled = false; btn.textContent = 'Pay ₹99 →'; }
        }
      },
      handler: async (response) => {
        _rzpInstance = null;
        if (btn) { btn.disabled = true; btn.textContent = 'Verifying...'; }
        await _handlePaymentSuccess(response, 'pro_monthly');
      }
    };

    _rzpInstance = new Razorpay(options);
    _rzpInstance.on('payment.failed', (resp) => {
      _rzpInstance = null;
      showToast('Payment failed: ' + (resp.error?.description || 'Unknown error'), 'error', 6000);
      if (btn) { btn.disabled = false; btn.textContent = 'Pay ₹99 →'; }
    });
    _rzpInstance.open();

  } catch (err) {
    console.warn('[payment] initiatePayment:', err.message);
    showToast('Could not start payment. Please try again.', 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Pay ₹99 →'; }
  }
}

async function _handlePaymentSuccess(response, plan) {
  showToast('Verifying payment...', 'info', 10000);

  try {
    // Get JWT token to authenticate the backend call (security fix)
    const token = await JR.Auth.getAccessToken();

    const res = await fetch('/.netlify/functions/verify-payment', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': token ? `Bearer ${token}` : ''
      },
      body: JSON.stringify({
        razorpay_order_id:   response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature:  response.razorpay_signature,
        plan
        // user_id removed — server extracts it from JWT now
      })
    });

    const result = await res.json();
    if (!result.success) throw new Error(result.error || 'Verification failed');

    // Update local state
    window._jrIsPro = true;
    if (window._jrProfile) window._jrProfile.plan = 'pro';
    updateAuthUI();
    closePaymentModal();
    _showSuccessModal();

  } catch (err) {
    console.warn('[payment] verify error:', err.message);
    showToast(
      err.message.includes('contact support')
        ? err.message
        : `Payment received but activation failed. Please email support@jobreadyai.com`,
      'error',
      10000
    );
    const btn = document.getElementById('payNowBtn');
    if (btn) { btn.disabled = false; btn.textContent = 'Pay ₹99 →'; }
  }
}

function _showSuccessModal() {
  document.getElementById('successModal')?.remove();
  const el = document.createElement('div');
  el.id = 'successModal';
  el.className = 'modal-overlay open';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-hidden', 'false');
  el.innerHTML = `
    <div class="modal-box" style="text-align:center;">
      <div style="font-size:3rem;margin-bottom:1rem;" aria-hidden="true">🎉</div>
      <h3>Welcome to Pro!</h3>
      <p style="margin:0.75rem 0 1.5rem;color:var(--gray);">
        You now have unlimited ATS scans and resume builds every day.
        Go land that dream job!
      </p>
      <button class="btn-modal-primary" onclick="document.getElementById('successModal').remove()">
        Start Using Pro →
      </button>
    </div>`;
  document.body.appendChild(el);
}

// ── Toast ──────────────────────────────────────────────────
// Toast style injected once via a <style> tag (not repeated per toast)
(function injectToastStyle() {
  if (document.getElementById('jrToastStyle')) return;
  const s = document.createElement('style');
  s.id = 'jrToastStyle';
  s.textContent = `
    #jrToast{
      position:fixed;bottom:1.5rem;right:1.5rem;z-index:9999;
      padding:0.85rem 1.25rem;border-radius:10px;
      font-family:'Inter',sans-serif;font-size:0.88rem;font-weight:500;
      max-width:360px;color:white;cursor:pointer;
      box-shadow:0 8px 30px rgba(0,0,0,0.3);
      animation:jrToastIn 0.3s ease;
    }
    #jrToast.info   {background:rgba(59,130,246,0.95);border:1px solid rgba(59,130,246,0.4);}
    #jrToast.success{background:rgba(34,197,94,0.95); border:1px solid rgba(34,197,94,0.4);}
    #jrToast.error  {background:rgba(239,68,68,0.95); border:1px solid rgba(239,68,68,0.4);}
    #jrToast.warning{background:rgba(234,179,8,0.95); border:1px solid rgba(234,179,8,0.4);}
    @keyframes jrToastIn{from{transform:translateY(16px);opacity:0}to{transform:translateY(0);opacity:1}}
  `;
  document.head.appendChild(s);
})();

let _toastTimer = null;

function showToast(msg, type = 'info', duration = 3500) {
  clearTimeout(_toastTimer);
  let el = document.getElementById('jrToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'jrToast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.onclick = () => el.remove();
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className   = type;
  _toastTimer = setTimeout(() => el?.remove(), duration);
}
