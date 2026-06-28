/**
 * JobReady AI — Auth Module
 * Login, signup, Google OAuth, session persistence, UI updates.
 *
 * Fixes applied:
 * - Event listeners registered once via flags (no double-registration)
 * - signOut state rolled back on failure
 * - Email regex validation added
 * - Duplicate submit prevented
 */

'use strict';

// ── Global auth state ──────────────────────────────────────
window._jrUser    = null;
window._jrProfile = null;
window._jrIsPro   = false;
window._jrSub     = null;

// ── Init ───────────────────────────────────────────────────
async function initAuth() {
  JR.Auth.onAuthStateChange(async (event, session) => {
    if (session?.user) {
      window._jrUser = session.user;
      await loadUserProfile(session.user.id);
    } else {
      window._jrUser    = null;
      window._jrProfile = null;
      window._jrIsPro   = false;
      window._jrSub     = null;
    }
    updateAuthUI();

    if (event === 'SIGNED_IN') {
      closeAuthModal();
      const intent = sessionStorage.getItem('jrai_intent');
      if (intent === 'upgrade') {
        sessionStorage.removeItem('jrai_intent');
        setTimeout(() => openPaymentModal(), 500);
      }
      if (typeof onUserSignedIn === 'function') onUserSignedIn();
    }

    if (event === 'TOKEN_REFRESHED') {
      // Session refreshed silently — nothing to do
    }
  });

  // Check for existing session on page load
  try {
    const session = await JR.Auth.getSession();
    if (session?.user) {
      window._jrUser = session.user;
      await loadUserProfile(session.user.id);
      updateAuthUI();
    }
  } catch (err) {
    console.warn('[auth] Could not restore session:', err.message);
  }

  // URL intent params
  const params = new URLSearchParams(window.location.search);
  if (params.get('signup') === '1' && !window._jrUser) {
    setTimeout(() => openAuthModal('signup'), 300);
  }
  if (params.get('upgrade') === '1') {
    if (window._jrUser) setTimeout(() => openPaymentModal(), 300);
    else {
      sessionStorage.setItem('jrai_intent', 'upgrade');
      setTimeout(() => openAuthModal('signup'), 300);
    }
  }

  // Register global event listeners exactly once
  _registerGlobalListeners();
}

let _listenersRegistered = false;
function _registerGlobalListeners() {
  if (_listenersRegistered) return;
  _listenersRegistered = true;

  // Close dropdown on outside click
  document.addEventListener('click', (e) => {
    const dd = document.getElementById('userDropdown');
    const avatar = document.getElementById('navAvatar');
    if (dd && !dd.contains(e.target) && !avatar?.contains(e.target)) {
      dd.classList.remove('open');
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAuthModal();
      if (typeof closePaymentModal === 'function') closePaymentModal();
    }
    // Enter to submit auth form
    if (e.key === 'Enter') {
      const modal = document.getElementById('authModal');
      if (modal?.classList.contains('open')) {
        e.preventDefault();
        handleAuthSubmit();
      }
    }
  });
}

// ── Profile loader ─────────────────────────────────────────
async function loadUserProfile(userId) {
  try {
    let profile = await JR.Profile.get(userId);
    if (!profile) {
      profile = await JR.Profile.upsert(userId, {
        email: window._jrUser.email,
        full_name:
          window._jrUser.user_metadata?.full_name ||
          window._jrUser.email.split('@')[0],
        plan: 'free'
      });
    }
    window._jrProfile = profile;

    const sub = await JR.Subscription.get(userId);
    window._jrSub   = sub;
    window._jrIsPro = JR.Subscription.isPro(sub);
  } catch (err) {
    // Non-fatal: user can still use the app, just without Pro features
    console.warn('[auth] Profile load failed:', err.message);
    window._jrProfile = { full_name: window._jrUser.email.split('@')[0], plan: 'free' };
    window._jrIsPro = false;
  }
}

// ── UI ─────────────────────────────────────────────────────
function updateAuthUI() {
  const user  = window._jrUser;
  const isPro = window._jrIsPro;

  const navUser     = document.getElementById('navUser');
  const navAuthBtns = document.getElementById('navAuthBtns');
  const navAvatar   = document.getElementById('navAvatar');
  const navPlanBadge = document.getElementById('navPlanBadge');
  const upgradeNavBtn = document.getElementById('upgradeNavBtn');

  if (user) {
    navUser     && (navUser.style.display     = 'flex');
    navAuthBtns && (navAuthBtns.style.display = 'none');

    const initials = _getInitials(window._jrProfile?.full_name || user.email);
    if (navAvatar) {
      navAvatar.textContent = initials;
      navAvatar.setAttribute('aria-label', `Account menu for ${window._jrProfile?.full_name || user.email}`);
    }

    if (navPlanBadge) {
      navPlanBadge.textContent = isPro ? 'PRO' : 'FREE';
      navPlanBadge.className   = 'plan-badge ' + (isPro ? 'pro' : 'free');
    }

    if (upgradeNavBtn) upgradeNavBtn.style.display = isPro ? 'none' : '';
  } else {
    navUser     && (navUser.style.display     = 'none');
    navAuthBtns && (navAuthBtns.style.display = 'flex');
  }

  if (typeof updateDashboard === 'function') updateDashboard();
}

function _getInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

// ── Auth Modal ─────────────────────────────────────────────
let _authTab = 'login';
let _authSubmitting = false;

function openAuthModal(tab = 'login') {
  const modal = document.getElementById('authModal');
  if (!modal) return;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  switchAuthTab(tab);
  setTimeout(() => document.getElementById('authEmail')?.focus(), 120);
}

function closeAuthModal() {
  const modal = document.getElementById('authModal');
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  clearAuthError();
  _authSubmitting = false;
}

function switchAuthTab(tab) {
  _authTab = tab;
  const isSignup = tab === 'signup';

  document.getElementById('tabLogin')?.classList.toggle('active', !isSignup);
  document.getElementById('tabSignup')?.classList.toggle('active', isSignup);

  const nameWrap = document.getElementById('authNameWrap');
  const confWrap = document.getElementById('authConfWrap');
  if (nameWrap) nameWrap.style.display = isSignup ? 'block' : 'none';
  if (confWrap) confWrap.style.display = isSignup ? 'block' : 'none';

  const submitBtn = document.getElementById('authSubmitBtn');
  if (submitBtn) submitBtn.textContent = isSignup ? 'Create Account' : 'Log In';

  const switchText = document.getElementById('authSwitchText');
  if (switchText) {
    switchText.innerHTML = isSignup
      ? `Already have an account? <button class="auth-switch-btn" onclick="switchAuthTab('login')">Log In</button>`
      : `Don't have an account? <button class="auth-switch-btn" onclick="switchAuthTab('signup')">Sign Up</button>`;
  }

  clearAuthError();
}

// ── Form submission ────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function handleAuthSubmit() {
  if (_authSubmitting) return; // prevent double submission

  const email = document.getElementById('authEmail')?.value.trim() || '';
  const pass  = document.getElementById('authPass')?.value || '';
  const conf  = document.getElementById('authConf')?.value || '';
  const name  = document.getElementById('authName')?.value.trim() || '';

  // Validate
  if (!email) return showAuthError('Please enter your email address.');
  if (!EMAIL_RE.test(email)) return showAuthError('Please enter a valid email address.');
  if (!pass) return showAuthError('Please enter your password.');
  if (pass.length < 6) return showAuthError('Password must be at least 6 characters.');
  if (_authTab === 'signup') {
    if (!name) return showAuthError('Please enter your full name.');
    if (pass !== conf) return showAuthError('Passwords do not match.');
  }

  _authSubmitting = true;
  setAuthLoading(true);

  try {
    if (_authTab === 'signup') {
      await JR.Auth.signUp(email, pass, name);
      showAuthError(
        '✅ Account created! Check your email to confirm, then log in.',
        'success'
      );
      setTimeout(() => switchAuthTab('login'), 3500);
    } else {
      await JR.Auth.signIn(email, pass);
      // onAuthStateChange fires and handles the rest
    }
  } catch (err) {
    showAuthError(_cleanAuthError(err.message));
  } finally {
    _authSubmitting = false;
    setAuthLoading(false);
  }
}

async function handleGoogleAuth() {
  setAuthLoading(true);
  try {
    await JR.Auth.signInWithGoogle();
    // Supabase handles redirect
  } catch (err) {
    showAuthError('Google sign-in failed. Please try again.');
    setAuthLoading(false);
  }
}

async function handleSignOut() {
  // Snapshot current state so we can roll back on error
  const prevUser    = window._jrUser;
  const prevProfile = window._jrProfile;
  const prevIsPro   = window._jrIsPro;

  // Optimistically clear state
  window._jrUser    = null;
  window._jrProfile = null;
  window._jrIsPro   = false;
  updateAuthUI();
  document.getElementById('userDropdown')?.classList.remove('open');

  try {
    await JR.Auth.signOut();
    window.location.reload();
  } catch (err) {
    // Roll back on failure
    window._jrUser    = prevUser;
    window._jrProfile = prevProfile;
    window._jrIsPro   = prevIsPro;
    updateAuthUI();
    if (typeof showToast === 'function') showToast('Sign out failed. Please try again.', 'error');
  }
}

// ── Auth UI helpers ────────────────────────────────────────
function setAuthLoading(loading) {
  const btn  = document.getElementById('authSubmitBtn');
  const gBtn = document.getElementById('googleBtn');

  if (btn) {
    btn.disabled    = loading;
    btn.textContent = loading
      ? 'Please wait...'
      : (_authTab === 'login' ? 'Log In' : 'Create Account');
  }
  if (gBtn) gBtn.disabled = loading;
}

function showAuthError(msg, type = 'error') {
  const el = document.getElementById('authError');
  if (!el) return;
  el.textContent = msg;
  el.style.display    = 'block';
  el.style.background = type === 'success' ? 'rgba(34,197,94,0.1)'  : 'rgba(239,68,68,0.1)';
  el.style.color      = type === 'success' ? '#86EFAC'               : '#FCA5A5';
  el.style.border     = type === 'success' ? '1px solid rgba(34,197,94,0.2)' : '1px solid rgba(239,68,68,0.2)';
}

function clearAuthError() {
  const el = document.getElementById('authError');
  if (el) el.style.display = 'none';
}

function _cleanAuthError(msg) {
  return msg
    .replace(/^AuthApiError:\s*/i, '')
    .replace(/Invalid login credentials/i, 'Incorrect email or password.')
    .replace(/User already registered/i, 'An account with this email already exists. Please log in.')
    .replace(/Email not confirmed/i, 'Please confirm your email before logging in.')
    .replace(/Password should be at least/i, 'Password must be at least 6 characters.')
    || 'Something went wrong. Please try again.';
}

// ── Dropdown ───────────────────────────────────────────────
function toggleUserDropdown() {
  const dd = document.getElementById('userDropdown');
  if (!dd) return;
  const open = dd.classList.toggle('open');
  dd.setAttribute('aria-expanded', open.toString());
}
