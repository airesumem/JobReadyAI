# ⚡ JobReady AI — Deployment Guide

AI-powered resume scorer + resume builder for India's job seekers.

---

## 📁 Project Structure

```
jobreadyai/
├── index.html                    ← Landing page
├── app.html                      ← Main application
├── supabase.sql                  ← Run in Supabase SQL editor
├── netlify.toml                  ← Netlify config
├── .env.example                  ← All required env variables
│
├── assets/
│   └── js/
│       ├── lib/
│       │   ├── supabase.js       ← Supabase client (fill in your keys)
│       │   └── aiProvider.js     ← AI abstraction layer
│       ├── auth.js               ← Login/signup/Google OAuth
│       ├── usage.js              ← Daily limits + upgrade modals
│       ├── dashboard.js          ← Usage counters + plan badge
│       ├── ats-scorer.js         ← ATS scoring UI + AI
│       └── resume-builder.js     ← Resume builder (3 templates)
│
└── netlify/
    └── functions/
        ├── generate.js           ← Resume generation (AI)
        ├── ats-score.js          ← ATS analysis (AI)
        ├── create-order.js       ← Razorpay order creation
        └── verify-payment.js     ← Payment verification + DB update
```

---

## 🚀 Deployment Checklist

Follow these steps IN ORDER. Do not skip any.

---

### STEP 1 — Supabase Setup

1. Go to **supabase.com** → Create new project
2. Choose region: **South Asia (Mumbai)** for lowest latency
3. Wait for project to be ready (~2 minutes)
4. Go to **SQL Editor** → **New Query**
5. Copy entire contents of `supabase.sql`
6. Paste and click **Run**
7. Confirm: all 3 tables created (profiles, subscriptions, usage_logs)

**Get your keys:**
- Go to **Settings → API**
- Copy: **Project URL** → this is your `SUPABASE_URL`
- Copy: **anon / public key** → this is your `SUPABASE_ANON_KEY`
- Copy: **service_role / secret key** → this is your `SUPABASE_SERVICE_ROLE_KEY`

**Enable Google OAuth:**
- Go to **Authentication → Providers → Google**
- Toggle: Enable Google provider
- Get Google OAuth credentials from **console.cloud.google.com**
- Create OAuth 2.0 credentials → Web application
- Add authorized redirect URI:
  `https://YOUR_PROJECT_ID.supabase.co/auth/v1/callback`
- Paste Client ID + Secret into Supabase Google provider settings

---

### STEP 2 — Update Frontend Keys

Open `assets/js/lib/supabase.js` and replace:

```javascript
const SUPABASE_URL = '__SUPABASE_URL__';        // ← replace this
const SUPABASE_ANON_KEY = '__SUPABASE_ANON_KEY__'; // ← replace this
```

With your actual Supabase values:

```javascript
const SUPABASE_URL = 'https://xxxxxxxxxxxxxxxx.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.xxxx';
```

---

### STEP 3 — Razorpay Setup

1. Go to **razorpay.com** → Create account
2. Complete KYC (required for live payments)
3. Go to **Settings → API Keys**
4. Generate test keys first
5. Note your **Key ID** and **Key Secret**

---

### STEP 4 — AI Provider Setup

**Option A: OpenRouter (Recommended)**
1. Go to **openrouter.ai** → Sign up
2. Add credits (starts at $5)
3. Go to **API Keys** → Create key
4. Copy the key starting with `sk-or-v1-`

**Option B: Anthropic Claude**
1. Go to **console.anthropic.com**
2. Create API key
3. Copy key starting with `sk-ant-`
4. Change `AI_PROVIDER=claude` in env vars

---

### STEP 5 — Netlify Deployment

1. Push your project to **GitHub**
   ```bash
   git init
   git add .
   git commit -m "Initial JobReady AI MVP"
   git remote add origin https://github.com/YOUR_USERNAME/jobreadyai.git
   git push -u origin main
   ```

2. Go to **netlify.com** → Add new site → Import from Git
3. Connect your GitHub repo
4. Build settings:
   - Build command: *(leave empty)*
   - Publish directory: `.`
5. Click **Deploy site**

---

### STEP 6 — Add Environment Variables in Netlify

Go to: **Site Configuration → Environment Variables → Add a variable**

Add ALL of these:

| Variable | Value |
|---|---|
| `OPENROUTER_API_KEY` | Your OpenRouter key |
| `AI_PROVIDER` | `openrouter` |
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Your Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase service role key |
| `RAZORPAY_KEY_ID` | Your Razorpay Key ID |
| `RAZORPAY_KEY_SECRET` | Your Razorpay Key Secret |
| `SITE_URL` | `https://your-site.netlify.app` |

After adding all variables → **Trigger a new deploy**

---

### STEP 7 — Update Supabase Auth Settings

1. Go to **Supabase → Authentication → URL Configuration**
2. Set **Site URL**: `https://your-site.netlify.app`
3. Add **Redirect URLs**:
   - `https://your-site.netlify.app`
   - `https://your-site.netlify.app/app.html`
   - `https://jobreadyai.com` *(after connecting domain)*
   - `https://jobreadyai.com/app.html`

---

### STEP 8 — Test Everything

Work through this checklist on your live Netlify URL:

```
□ Landing page loads correctly
□ "Score My Resume" button → goes to /app.html#scorer
□ Sign Up with email works
□ Email verification arrives (check spam)
□ Login with email works
□ Google OAuth works
□ Dashboard shows usage counters (3 ATS / 2 Resume)
□ ATS Scorer: paste resume + JD → click Score → results appear
□ ATS Scorer: guest gets 2 uses then signup prompt
□ ATS Scorer: logged-in free user gets 3 uses then upgrade modal
□ Resume Builder: fill form → Generate → resume appears
□ Resume Builder: all 3 templates work (Classic, Modern, Minimal)
□ Resume Builder: Print/PDF works
□ Resume Builder: Edit mode works
□ Payment: click Upgrade → Razorpay modal opens (test mode)
□ Payment: use test card 4111 1111 1111 1111 → verify success
□ Post-payment: plan badge changes to PRO
□ Post-payment: usage limits removed (shows ∞)
□ Sign Out works
□ Mobile: test on 375px width
```

---

### STEP 9 — Connect Custom Domain

1. Buy domain at **namecheap.com** or **godaddy.in**
   - Recommended: `jobreadyai.com` (~₹800/year)

2. In Netlify: **Domain Management → Add custom domain**
   - Type: `jobreadyai.com` → Verify

3. Update DNS at your registrar:
   - Change nameservers to Netlify's:
     ```
     dns1.p01.nsone.net
     dns2.p01.nsone.net
     dns3.p01.nsone.net
     dns4.p01.nsone.net
     ```

4. Wait for DNS propagation (10 min to 24 hours)

5. In Netlify: **HTTPS → Provision certificate** (free SSL)

6. Update `SITE_URL` env var to `https://jobreadyai.com`

7. Update Supabase redirect URLs to include `jobreadyai.com`

8. Update Razorpay: **Settings → Website** → add `jobreadyai.com`

---

### STEP 10 — Switch to Live Payments

1. Go to **Razorpay → Settings → API Keys**
2. Generate **Live** keys (after KYC approval)
3. Update in Netlify env vars:
   - `RAZORPAY_KEY_ID` → live key ID (`rzp_live_...`)
   - `RAZORPAY_KEY_SECRET` → live key secret
4. Redeploy

---

## 💰 Pricing

| Plan | Price | ATS Scans | Resume Builds |
|---|---|---|---|
| Free | ₹0 | 3/day | 2/day |
| Pro | ₹99/month | Unlimited | Unlimited |

---

## 🔑 Test Razorpay Cards

| Card | Number | CVV | Expiry |
|---|---|---|---|
| Success | 4111 1111 1111 1111 | Any 3 digits | Any future date |
| Failure | 4000 0000 0000 0002 | Any | Any |

---

## 🔧 Switching AI Providers

Change `AI_PROVIDER` env var in Netlify:
- `openrouter` → uses OpenRouter (default)
- `claude` → uses Anthropic Claude directly
- `gemini` → uses Google Gemini

No code changes needed. Redeploy after changing.

---

## 📧 Support

After launch, set up: `support@jobreadyai.com`
Use **Zoho Mail** (free) or **Google Workspace** (₹125/month)

---

## 🗺️ Phase 2 Roadmap (After Validation)

- [ ] AI Interview Coach (`/interview` route)
- [ ] Referral system (bonus uses)
- [ ] Admin dashboard
- [ ] Email notifications (Resend)
- [ ] Lifetime plan (₹350)
- [ ] Additional resume templates
- [ ] LinkedIn profile optimizer

---

Built with ❤️ in India · jobreadyai.com
