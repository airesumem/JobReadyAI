/**
 * JobReady AI — Shared Netlify Function Utilities
 * Fixes: duplicate CORS code, missing rate limiting, missing timeouts
 */

'use strict';

// ── Allowed Origins ────────────────────────────────────────
const ALLOWED_ORIGINS = [
  'https://jobreadyai.com',
  'https://www.jobreadyai.com',
  'https://jobreadyai.in',
  'https://www.jobreadyai.in',
  process.env.SITE_URL
].filter(Boolean);

// ── CORS Headers ───────────────────────────────────────────
// Never use wildcard in production. Always echo the requesting
// origin only if it is in the allowlist.
function corsHeaders(origin) {
  const isAllowed = ALLOWED_ORIGINS.includes(origin);
  // In development (no SITE_URL set, localhost) allow the request but
  // still do not use wildcard — use the first allowed origin as fallback.
  const allowedOrigin = isAllowed ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY'
  };
}

function optionsResponse(origin) {
  return { statusCode: 204, headers: corsHeaders(origin), body: '' };
}

function errorResponse(origin, statusCode, message) {
  return {
    statusCode,
    headers: corsHeaders(origin),
    body: JSON.stringify({ error: message })
  };
}

function successResponse(origin, data) {
  return {
    statusCode: 200,
    headers: corsHeaders(origin),
    body: JSON.stringify(data)
  };
}

// ── Simple In-Memory Rate Limiter ──────────────────────────
// Netlify spins up separate function instances so this is
// per-instance limiting — good enough to prevent accidental
// runaway loops and basic abuse. For stricter limits, use
// Upstash Redis (drop-in swap, no architecture change needed).
const _rateLimitStore = new Map();

/**
 * @param {string} key        - identifier (IP address recommended)
 * @param {number} maxReqs    - requests allowed per window
 * @param {number} windowMs   - window size in milliseconds
 * @returns {boolean}         - true = allowed, false = rate limited
 */
function checkRateLimit(key, maxReqs = 20, windowMs = 60_000) {
  const now = Date.now();
  const record = _rateLimitStore.get(key) || { count: 0, resetAt: now + windowMs };

  // Reset window if expired
  if (now > record.resetAt) {
    record.count = 0;
    record.resetAt = now + windowMs;
  }

  record.count++;
  _rateLimitStore.set(key, record);

  // Prevent unbounded map growth
  if (_rateLimitStore.size > 500) {
    for (const [k, v] of _rateLimitStore) {
      if (now > v.resetAt) _rateLimitStore.delete(k);
    }
  }

  return record.count <= maxReqs;
}

// ── Input Sanitization ─────────────────────────────────────
/**
 * Strip characters that could be used for prompt injection.
 * Keeps all normal text, punctuation, and unicode (for Indian
 * language names etc.) but removes null bytes and control chars.
 */
function sanitizeText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\0/g, '')                          // null bytes
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F]/g, '') // control chars except \t \n \r
    .slice(0, 20000);                            // hard cap
}

// ── Fetch with Timeout ─────────────────────────────────────
async function fetchWithTimeout(url, options, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Request timed out after ' + timeoutMs / 1000 + 's');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ── Parse Body Safely ──────────────────────────────────────
function parseBody(raw, maxBytes = 100_000) {
  if (!raw) return {};
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw new Error('Request body too large');
  return JSON.parse(raw);
}

// ── Get Client IP ──────────────────────────────────────────
function getClientIp(event) {
  return (
    event.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
    event.headers?.['client-ip'] ||
    'unknown'
  );
}

module.exports = {
  corsHeaders,
  optionsResponse,
  errorResponse,
  successResponse,
  checkRateLimit,
  sanitizeText,
  fetchWithTimeout,
  parseBody,
  getClientIp
};
