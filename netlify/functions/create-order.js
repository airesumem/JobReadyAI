/**
 * JobReady AI — Create Razorpay Order
 * POST /.netlify/functions/create-order
 * Body: { plan }
 *
 * Security: rate-limited (5 orders/min per IP), validates plan,
 * never exposes key secret.
 */

'use strict';

const {
  optionsResponse, errorResponse, successResponse,
  checkRateLimit, parseBody, getClientIp, fetchWithTimeout
} = require('./lib/utils');

const PLANS = {
  pro_monthly: {
    amount: 9900,       // ₹99 in paise
    currency: 'INR',
    description: 'JobReady AI Pro — Monthly'
  }
};

exports.handler = async function (event) {
  const origin = event.headers?.origin || '';

  if (event.httpMethod === 'OPTIONS') return optionsResponse(origin);
  if (event.httpMethod !== 'POST') return errorResponse(origin, 405, 'Method not allowed');

  // Rate limit: 5 order attempts per minute per IP
  const ip = getClientIp(event);
  if (!checkRateLimit(`order:${ip}`, 5, 60_000)) {
    return errorResponse(origin, 429, 'Too many payment attempts. Please wait a moment.');
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    console.error('[create-order] Missing Razorpay credentials in environment');
    return errorResponse(origin, 503, 'Payment service is temporarily unavailable.');
  }

  let body;
  try {
    body = parseBody(event.body, 1000);
  } catch {
    return errorResponse(origin, 400, 'Invalid request');
  }

  const plan = (body.plan || 'pro_monthly').toString().trim();
  const planConfig = PLANS[plan];

  if (!planConfig) {
    return errorResponse(origin, 400, 'Invalid plan selected');
  }

  const orderPayload = {
    amount: planConfig.amount,
    currency: planConfig.currency,
    receipt: `jrai_${Date.now()}`,
    notes: { plan, product: 'JobReady AI' }
  };

  const credentials = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  try {
    const response = await fetchWithTimeout(
      'https://api.razorpay.com/v1/orders',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${credentials}`
        },
        body: JSON.stringify(orderPayload)
      },
      10_000  // 10 second timeout
    );

    if (!response.ok) {
      // Log status code only, not the full Razorpay error (may contain sensitive info)
      console.error('[create-order] Razorpay HTTP error:', response.status);
      throw new Error(`Razorpay returned ${response.status}`);
    }

    const order = await response.json();

    // Return only what the frontend needs — never the secret
    return successResponse(origin, {
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId   // Public key only — safe to expose
    });

  } catch (err) {
    console.error('[create-order] error:', err.message.slice(0, 100));
    const isTimeout = err.message.includes('timed out');
    return errorResponse(
      origin,
      isTimeout ? 504 : 502,
      isTimeout
        ? 'Payment service timed out. Please try again.'
        : 'Could not create payment order. Please try again.'
    );
  }
};
