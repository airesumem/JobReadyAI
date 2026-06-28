/**
 * JobReady AI — Resume Generation Function
 * POST /.netlify/functions/generate
 * Body: { prompt, fileData?, fileType?, isVision? }
 *
 * Security: rate-limited, sanitized, timeout-protected.
 * Keys never exposed to frontend.
 */

'use strict';

const ai = require('./lib/aiProvider');
const {
  optionsResponse, errorResponse, successResponse,
  checkRateLimit, sanitizeText, parseBody, getClientIp
} = require('./lib/utils');

// Allowed file types for vision uploads
const ALLOWED_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

// Max base64 file size (~3MB decoded)
const MAX_FILE_BYTES = 4_000_000;

exports.handler = async function (event) {
  const origin = event.headers?.origin || '';

  if (event.httpMethod === 'OPTIONS') return optionsResponse(origin);
  if (event.httpMethod !== 'POST') return errorResponse(origin, 405, 'Method not allowed');

  // Rate limit: 15 resume generations per minute per IP
  const ip = getClientIp(event);
  if (!checkRateLimit(`gen:${ip}`, 15, 60_000)) {
    return errorResponse(origin, 429, 'Too many requests. Please wait a moment and try again.');
  }

  let body;
  try {
    body = parseBody(event.body, 200_000); // allow larger for file uploads
  } catch {
    return errorResponse(origin, 400, 'Invalid request body');
  }

  const { prompt, fileData, fileType, isVision } = body;

  // Validate prompt
  if (!prompt || typeof prompt !== 'string') {
    return errorResponse(origin, 400, 'Prompt is required');
  }
  const cleanPrompt = sanitizeText(prompt);
  if (cleanPrompt.length < 10) {
    return errorResponse(origin, 400, 'Prompt is too short');
  }

  // Validate file if provided
  if (isVision) {
    if (!fileData || !fileType) {
      return errorResponse(origin, 400, 'File data and type required for vision mode');
    }
    if (!ALLOWED_FILE_TYPES.includes(fileType)) {
      return errorResponse(origin, 400, 'Unsupported file type');
    }
    if (fileData.length > MAX_FILE_BYTES) {
      return errorResponse(origin, 400, 'File too large. Maximum size is 3MB.');
    }
  }

  try {
    let text;
    if (isVision && fileData && fileType) {
      text = await ai.completeWithFile(cleanPrompt, fileData, fileType, {
        maxTokens: 3000,
        temperature: 0.3
      });
    } else {
      text = await ai.complete(cleanPrompt, { maxTokens: 3000, temperature: 0.3 });
    }

    return successResponse(origin, {
      choices: [{ message: { content: text } }]
    });

  } catch (err) {
    // Log minimal info — never log user content
    console.error('[generate] AI error:', err.message.slice(0, 200));

    const isTimeout = err.message.includes('timed out');
    return errorResponse(
      origin,
      isTimeout ? 504 : 500,
      isTimeout
        ? 'The AI took too long to respond. Please try again.'
        : 'Resume generation failed. Please try again.'
    );
  }
};
