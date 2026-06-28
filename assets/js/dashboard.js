/**
 * JobReady AI — Dashboard Module
 * Usage counters, plan badge, onboarding state, reset timer.
 *
 * Fixes:
 * - setInterval cleared on tab switch (no leak)
 * - skeleton loading state before counters load
 * - first-time user onboarding empty state
 * - only runs when dashboard tab is active
 */

'use strict';

let _dashIntervalId  = null;
let _isDashActive    = false;

// Called by app.html tab switcher when dashboard becomes visible
function onDashboardActivated() {
  _isDashActive = true;
  updateDashboard();
  _startResetCountdown();
}

// Called when user navigates away from dashboard
function onDashboardDeactivated() {
  _isDashActive = false;
  _stopResetCountdown();
}

function _startResetCountdown() {
  _stopResetCountdown(); // clear any existing interval first
  _dashIntervalId = setInterval(() => {
    if (!_isDashActive) { _stopResetCountdown(); return; }
    _updateResetTime();
  }, 60_000);
}

function _stopResetCountdown() {
  if (_dashIntervalId !== null) {
    clearInterval(_dashIntervalId);
    _dashIntervalId = null;
  }
}

// ── Main update ────────────────────────────────────────────
async function updateDashboard() {
  if (!_isDashActive) return;

  const user    = window._jrUser;
  const profile = window._jrProfile;
  const isPro   = window._jrIsPro;

  // Welcome message
  const welcomeEl = document.getElementById('dashWelcome');
  if (welcomeEl) {
    const name = (profile?.full_name || user?.email || 'there').split(/\s+/)[0];
    welcomeEl.textContent = user
      ? `Welcome back, ${name} 👋`
      : 'Welcome to JobReady AI 👋';
  }

  // Plan badge
  const planEl = document.getElementById('dashPlan');
  if (planEl) {
    planEl.textContent = isPro ? '⭐ PRO' : 'FREE';
    planEl.className   = 'dash-plan-badge ' + (isPro ? 'pro' : 'free');
  }

  // Upgrade banner
  const banner = document.getElementById('upgradeBanner');
  if (banner) banner.style.display = isPro ? 'none' : 'flex';

  // Onboarding empty state (first-time user, no usage yet)
  await _maybeShowOnboarding(user);

  // Usage counters (show skeletons first)
  _showCounterSkeletons();
  await updateUsageCounters();

  // Reset countdown
  _updateResetTime();
}

async function _maybeShowOnboarding(user) {
  const onboardingEl = document.getElementById('dashOnboarding');
  if (!onboardingEl) return;

  if (!user) {
    onboardingEl.style.display = 'block';
    onboardingEl.innerHTML = `
      <div class="onboarding-card">
        <div class="onboarding-icon">👋</div>
        <h3>Get started in seconds</h3>
        <p>No account needed for your first 2 uses. Sign up free to unlock 3 ATS scans + 2 resume builds every day.</p>
        <div class="onboarding-steps">
          <div class="onboarding-step">
            <span class="step-num">1</span>
            <span>Paste your resume + job description</span>
          </div>
          <div class="onboarding-step">
            <span class="step-num">2</span>
            <span>Get your ATS score instantly</span>
          </div>
          <div class="onboarding-step">
            <span class="step-num">3</span>
            <span>Fix the gaps and apply with confidence</span>
          </div>
        </div>
        <button class="btn-modal-primary" onclick="showTab('scorer')" style="margin-top:1rem;">
          ⚡ Score My Resume Now
        </button>
      </div>`;
    return;
  }

  // Check if this user has ever used any tool
  try {
    const { count } = await JR.db
      .from('usage_logs')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id);

    if ((count || 0) === 0) {
      onboardingEl.style.display = 'block';
      onboardingEl.innerHTML = `
        <div class="onboarding-card">
          <div class="onboarding-icon">🎯</div>
          <h3>Ready to get hired faster?</h3>
          <p>Start by scoring your resume against a job description — it takes less than 60 seconds.</p>
          <button class="btn-modal-primary" onclick="showTab('scorer')" style="margin-top:1rem;">
            ⚡ Score My First Resume
          </button>
        </div>`;
    } else {
      onboardingEl.style.display = 'none';
    }
  } catch {
    onboardingEl.style.display = 'none';
  }
}

// ── Usage Counters ─────────────────────────────────────────
function _showCounterSkeletons() {
  ['atsCounter', 'resumeCounter'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `
      <div class="counter-skeleton">
        <div class="skel skel-num"></div>
        <div class="skel skel-label"></div>
        <div class="skel skel-bar"></div>
      </div>`;
  });
}

async function updateUsageCounters() {
  const user  = window._jrUser;
  const isPro = window._jrIsPro;

  if (isPro) {
    setCounter('atsCounter',    null, null, true);
    setCounter('resumeCounter', null, null, true);
    return;
  }

  if (user) {
    try {
      const [atsCount, resumeCount] = await Promise.all([
        JR.Usage.getDailyCount(user.id, 'ats_scorer'),
        JR.Usage.getDailyCount(user.id, 'resume_builder')
      ]);
      setCounter('atsCounter',    atsCount,    JR.Usage.LIMITS.free.ats_scorer);
      setCounter('resumeCounter', resumeCount, JR.Usage.LIMITS.free.resume_builder);
    } catch {
      setCounter('atsCounter',    0, JR.Usage.LIMITS.free.ats_scorer);
      setCounter('resumeCounter', 0, JR.Usage.LIMITS.free.resume_builder);
    }
  } else {
    const counts = JR.Usage.getGuestCounts();
    setCounter('atsCounter',    counts.ats_scorer    || 0, JR.Usage.GUEST_LIMIT);
    setCounter('resumeCounter', counts.resume_builder || 0, JR.Usage.GUEST_LIMIT);
  }
}

function setCounter(id, used, limit, unlimited = false) {
  const el = document.getElementById(id);
  if (!el) return;

  if (unlimited) {
    el.innerHTML = `
      <div class="counter-num" style="color:var(--blue)">∞</div>
      <div class="counter-label">Unlimited · Pro</div>
      <div class="counter-bar">
        <div class="counter-fill" style="width:100%;background:linear-gradient(90deg,var(--blue),var(--violet))"></div>
      </div>`;
    return;
  }

  const remaining = Math.max(0, limit - used);
  const pct       = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const color     = remaining === 0 ? '#EF4444' : remaining === 1 ? '#F59E0B' : 'var(--blue)';

  el.innerHTML = `
    <div class="counter-num" style="color:${color}">${remaining}</div>
    <div class="counter-label">of ${limit} left today</div>
    <div class="counter-bar" role="progressbar" aria-valuenow="${remaining}" aria-valuemax="${limit}" aria-label="${remaining} of ${limit} uses remaining">
      <div class="counter-fill" style="width:${100 - pct}%;background:${color};transition:width 0.6s ease;"></div>
    </div>`;
}

function _updateResetTime() {
  const el = document.getElementById('dashResetTime');
  if (!el) return;
  const ms = JR.Usage.getMsUntilMidnightIST();
  el.textContent = `Resets in ${JR.Usage.formatCountdown(ms)}`;
}
