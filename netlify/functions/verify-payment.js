/**
 * JobReady AI — Verify Razorpay Payment & Activate Pro
 * POST /.netlify/functions/verify-payment
 * Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature, plan }
 *
 * CRITICAL SECURITY FIX: user_id is no longer accepted from the frontend.
 * It is extracted from the Supabase JWT Authorization header instead,
 * preventing user spoofing attacks.
 */

'use strict';

const crypto = require('crypto');
const {
  optionsResponse, errorResponse, successResponse,
  checkRateLimit, parseBody, getClientIp, fetchWithTimeout
} = require('./lib/utils');

const VALID_PLANS = ['pro_monthly'];

// Extract user from Supabase JWT without the SDK (lightweight)
async function getUserFromToken(authHeader, supabaseUrl, supabaseKey) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7);

  // Use Supabase's /auth/v1/user endpoint to validate the token server-side
  const res = await fetchWithTimeout(
    `${supabaseUrl}/auth/v1/user`,
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'apikey': supabaseKey
      }
    },
    5000
  );

  if (!res.ok) return null;
  const data = await res.json();
  return data?.id ? data : null;
}

async function updateSupabase(userId, plan, paymentId, orderId, supabaseUrl, supabaseKey) {
  const expiresAt = plan === 'pro_monthly'
    ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    : null;

  // Insert subscription (allow duplicates — idempotent on payment_id)
  const subRes = await fetchWithTimeout(
    `${supabaseUrl}/rest/v1/subscriptions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseKey}`,
        'apikey': supabaseKey,
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        user_id: userId,
        plan,
        payment_id: paymentId,
        order_id: orderId,
        amount: 9900,
        started_at: new Date().toISOString(),
        expires_at: expiresAt
      })
    },
    10_000
  );

  if (!subRes.ok) {
    const err = await subRes.text();
    throw new Error(`Subscription insert failed: ${subRes.status}`);
  }

  // Update profile plan field
  const profileRes = await fetchWithTimeout(
    `${supabaseUrl}/rest/v1/profiles?id=eq.${userId}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseKey}`,
        'apikey': supabaseKey
      },
      body: JSON.stringify({ plan: 'pro', updated_at: new Date().toISOString() })
    },
    10_000
  );

  if (!profileRes.ok) {
    throw new Error(`Profile update failed: ${profileRes.status}`);
  }

  return expiresAt;
}

exports.handler = async function (event) {
  const origin = event.headers?.origin || '';

  if (event.httpMethod === 'OPTIONS') return optionsResponse(origin);
  if (event.httpMethod !== 'POST') return errorResponse(origin, 405, 'Method not allowed');

  // Rate limit: 5 verifications per minute per IP
  const ip = getClientIp(event);
  if (!checkRateLimit(`verify:${ip}`, 5, 60_000)) {
    return errorResponse(origin, 429, 'Too many requests. Please wait a moment.');
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!keySecret || !supabaseUrl || !supabaseKey) {
    console.error('[verify-payment] Missing environment variables');
    return errorResponse(origin, 503, 'Payment verification service unavailable.');
  }

  // ── CRITICAL: Get user from JWT, not from request body ──
  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  let user;
  try {
    user = await getUserFromToken(authHeader, supabaseUrl, supabaseKey);
  } catch (err) {
    console.error('[verify-payment] Token validation error:', err.message.slice(0, 100));
  }

  if (!user?.id) {
    return errorResponse(origin, 401, 'Authentication required. Please log in and try again.');
  }

  let body;
  try {
    body = parseBody(event.body, 2000);
  } catch {
    return errorResponse(origin, 400, 'Invalid request body');
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, plan } = body;

  // Validate all required payment fields
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !plan) {
    return errorResponse(origin, 400, 'Missing payment verification fields');
  }

  // Validate plan
  if (!VALID_PLANS.includes(plan)) {
    return errorResponse(origin, 400, 'Invalid plan');
  }

  // Validate field formats (Razorpay IDs have known patterns)
  if (!/^order_[a-zA-Z0-9]+$/.test(razorpay_order_id)) {
    return errorResponse(origin, 400, 'Invalid order ID format');
  }
  if (!/^pay_[a-zA-Z0-9]+$/.test(razorpay_payment_id)) {
    return errorResponse(origin, 400, 'Invalid payment ID format');
  }

  // ── Verify Razorpay HMAC signature ──
  const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
  const expectedSig = crypto.createHmac('sha256', keySecret).update(payload).digest('hex');

  // Use timingSafeEqual to prevent timing attacks
  const sigBuffer = Buffer.from(razorpay_signature, 'hex');
  const expectedBuffer = Buffer.from(expectedSig, 'hex');
  const sigValid = sigBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(sigBuffer, expectedBuffer);

  if (!sigValid) {
    console.error('[verify-payment] Signature mismatch for order:', razorpay_order_id);
    return errorResponse(origin, 400, 'Payment verification failed. Please contact support.');
  }

  try {
    const expiresAt = await updateSupabase(
      user.id, plan, razorpay_payment_id, razorpay_order_id,
      supabaseUrl, supabaseKey
    );

    console.log(`[verify-payment] Activated plan=${plan} for user=${user.id.slice(0, 8)}...`);

    return successResponse(origin, { success: true, plan, expires_at: expiresAt });

  } catch (err) {
    console.error('[verify-payment] DB update error:', err.message.slice(0, 200));
    return errorResponse(
      origin, 500,
      'Payment verified but account activation failed. Please contact support@jobreadyai.com with your payment ID: ' + razorpay_payment_id
    );
  }
};
