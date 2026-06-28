/**
 * JobReady AI — Supabase Client
 * Single instance shared across entire app via window.JR
 *
 * IMPORTANT: Replace the two placeholder strings below with your
 * real Supabase project values before deploying.
 * Settings → API in your Supabase dashboard.
 */

'use strict';

const SUPABASE_URL = 'https://bgfmatmznqkcvfyphufq.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_mTzZiWF7W2Nv0P-xCa55rw_GfKwU9yO';

// Guard: catch missing config early with a clear message
if (SUPABASE_URL.includes('__') || SUPABASE_ANON_KEY.includes('__')) {
  console.error(
    '[JobReady AI] Supabase keys not configured.\n' +
    'Open assets/js/lib/supabase.js and replace __SUPABASE_URL__ and __SUPABASE_ANON_KEY__.'
  );
}

const { createClient } = supabase; // loaded from CDN in app.html
const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true
  }
});

// ── Auth ───────────────────────────────────────────────────
const Auth = {
  async signUp(email, password, fullName) {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } }
    });
    if (error) throw error;
    return data;
  },

  async signIn(email, password) {
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signInWithGoogle() {
    const { data, error } = await db.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/app.html' }
    });
    if (error) throw error;
    return data;
  },

  async signOut() {
    const { error } = await db.auth.signOut();
    if (error) throw error;
  },

  async getSession() {
    const { data, error } = await db.auth.getSession();
    if (error) throw error;
    return data?.session || null;
  },

  // Returns the current JWT access token for authenticating backend calls
  async getAccessToken() {
    const { data } = await db.auth.getSession();
    return data?.session?.access_token || null;
  },

  onAuthStateChange(callback) {
    return db.auth.onAuthStateChange(callback);
  }
};

// ── Profile ────────────────────────────────────────────────
const Profile = {
  async get(userId) {
    const { data, error } = await db
      .from('profiles')
      .select('id, full_name, email, plan, created_at')
      .eq('id', userId)
      .single();
    // PGRST116 = row not found — not an error, profile just doesn't exist yet
    if (error && error.code !== 'PGRST116') throw error;
    return data || null;
  },

  async upsert(userId, updates) {
    const { data, error } = await db
      .from('profiles')
      .upsert(
        { id: userId, ...updates, updated_at: new Date().toISOString() },
        { onConflict: 'id' }
      )
      .select('id, full_name, email, plan, created_at')
      .single();
    if (error) throw error;
    return data;
  }
};

// ── Subscription ───────────────────────────────────────────
const Subscription = {
  async get(userId) {
    const { data, error } = await db
      .from('subscriptions')
      .select('id, plan, started_at, expires_at')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data || null;
  },

  isPro(sub) {
    if (!sub) return false;
    if (sub.plan === 'lifetime') return true;
    if (sub.plan === 'pro_monthly') {
      return !sub.expires_at || new Date(sub.expires_at) > new Date();
    }
    return false;
  }
};

// ── Usage ──────────────────────────────────────────────────
const Usage = {
  LIMITS: {
    free: { ats_scorer: 3, resume_builder: 2 },
    pro:  { ats_scorer: Infinity, resume_builder: Infinity }
  },

  GUEST_LIMIT: 2,

  getTodayIST() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  },

  getMsUntilMidnightIST() {
    const now = new Date();
    const istString = now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' });
    const ist = new Date(istString);
    const midnight = new Date(ist);
    midnight.setDate(midnight.getDate() + 1);
    midnight.setHours(0, 0, 0, 0);
    return Math.max(0, midnight - ist);
  },

  formatCountdown(ms) {
    const totalMinutes = Math.floor(ms / 60_000);
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${h}h ${m}m`;
  },

  async getDailyCount(userId, tool) {
    const { count, error } = await db
      .from('usage_logs')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('tool', tool)
      .eq('date', this.getTodayIST());
    if (error) throw error;
    return count || 0;
  },

  async logUsage(userId, tool) {
    const { error } = await db
      .from('usage_logs')
      .insert({ user_id: userId, tool, date: this.getTodayIST() });
    if (error) throw error;
  },

  // Guest counts stored in localStorage with daily reset
  getGuestCounts() {
    const today = this.getTodayIST();
    try {
      const raw = localStorage.getItem('jrai_guest');
      const stored = raw ? JSON.parse(raw) : {};
      if (stored.date !== today) {
        const fresh = { date: today, ats_scorer: 0, resume_builder: 0 };
        localStorage.setItem('jrai_guest', JSON.stringify(fresh));
        return fresh;
      }
      return stored;
    } catch {
      // localStorage unavailable (private browsing, etc.)
      return { date: today, ats_scorer: 0, resume_builder: 0 };
    }
  },

  incrementGuestCount(tool) {
    const counts = this.getGuestCounts();
    counts[tool] = (counts[tool] || 0) + 1;
    try {
      localStorage.setItem('jrai_guest', JSON.stringify(counts));
    } catch { /* ignore */ }
    return counts[tool];
  },

  async canUse(userId, tool, isPro) {
    if (isPro) return { allowed: true, remaining: Infinity, count: 0 };

    const limit = this.LIMITS.free[tool] ?? 3;

    if (userId) {
      const count = await this.getDailyCount(userId, tool);
      const remaining = Math.max(0, limit - count);
      return { allowed: count < limit, remaining, count };
    }

    // Guest
    const counts = this.getGuestCounts();
    const count = counts[tool] || 0;
    const remaining = Math.max(0, this.GUEST_LIMIT - count);
    return { allowed: count < this.GUEST_LIMIT, remaining, count };
  }
};

window.JR = { db, Auth, Profile, Subscription, Usage };
