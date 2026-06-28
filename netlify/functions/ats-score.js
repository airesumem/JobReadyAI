/**
 * JobReady AI — ATS Resume Scorer
 * POST /.netlify/functions/ats-score
 * Body: { resumeText, jobDescription }
 *
 * Security: rate-limited (10/min per IP), sanitized inputs,
 * timeout-protected, structured JSON validation.
 */

'use strict';

const ai = require('./lib/aiProvider');
const {
  optionsResponse, errorResponse, successResponse,
  checkRateLimit, sanitizeText, parseBody, getClientIp
} = require('./lib/utils');

const REQUIRED_FIELDS = [
  'overall_score', 'keyword_score', 'section_score', 'readability_score',
  'matched_keywords', 'missing_keywords', 'suggestions', 'quick_fixes', 'summary'
];

function clampScore(val) {
  const n = Number(val);
  return isNaN(n) ? 0 : Math.min(100, Math.max(0, Math.round(n)));
}

function parseAIResponse(text) {
  const cleaned = text.replace(/```json|```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('AI did not return valid JSON');
    return JSON.parse(match[0]);
  }
}

exports.handler = async function (event) {
  const origin = event.headers?.origin || '';

  if (event.httpMethod === 'OPTIONS') return optionsResponse(origin);
  if (event.httpMethod !== 'POST') return errorResponse(origin, 405, 'Method not allowed');

  // Rate limit: 10 ATS scans per minute per IP
  const ip = getClientIp(event);
  if (!checkRateLimit(`ats:${ip}`, 10, 60_000)) {
    return errorResponse(origin, 429, 'Too many requests. Please wait a moment and try again.');
  }

  let body;
  try {
    body = parseBody(event.body, 50_000);
  } catch {
    return errorResponse(origin, 400, 'Invalid request body');
  }

  // Sanitize inputs
  const resumeText = sanitizeText(body.resumeText || '');
  const jobDescription = sanitizeText(body.jobDescription || '');

  // Validate
  if (!resumeText || !jobDescription) {
    return errorResponse(origin, 400, 'Resume text and job description are required');
  }
  if (resumeText.length < 100) {
    return errorResponse(origin, 400, 'Resume is too short. Please paste your full resume.');
  }
  if (resumeText.length > 15000) {
    return errorResponse(origin, 400, 'Resume is too long. Please paste the text version only.');
  }
  if (jobDescription.length < 50) {
    return errorResponse(origin, 400, 'Job description is too short.');
  }
  if (jobDescription.length > 10000) {
    return errorResponse(origin, 400, 'Job description is too long.');
  }

  const prompt = `You are an expert ATS (Applicant Tracking System) analyst with 20 years of HR experience.

Analyze the resume against the job description and return ONLY a valid JSON object.

RESUME:
${resumeText}

JOB DESCRIPTION:
${jobDescription}

Return ONLY this exact JSON structure (no markdown, no backticks, no explanation):
{
  "overall_score": <integer 0-100>,
  "keyword_score": <integer 0-100>,
  "section_score": <integer 0-100>,
  "readability_score": <integer 0-100>,
  "matched_keywords": [<up to 15 keyword strings found in both>],
  "missing_keywords": [<up to 10 important JD keywords missing from resume>],
  "suggestions": [
    {"issue": "<specific problem>", "fix": "<specific actionable fix>", "priority": "<High|Medium|Low>"}
  ],
  "quick_fixes": [
    {"before": "<weak resume text>", "after": "<improved version>"}
  ],
  "summary": "<2-3 sentence overall assessment>",
  "section_feedback": {
    "has_summary": <boolean>,
    "has_experience": <boolean>,
    "has_education": <boolean>,
    "has_skills": <boolean>,
    "has_contact": <boolean>
  }
}

RULES:
- overall_score = (keyword_score * 0.4) + (section_score * 0.3) + (readability_score * 0.3)
- suggestions: exactly 5 items, ordered High to Low priority
- quick_fixes: exactly 3 items with concrete before/after text
- matched_keywords: only keywords genuinely present in both documents
- Return ONLY the JSON object. Nothing else.`;

  try {
    const text = await ai.complete(prompt, { maxTokens: 2000, temperature: 0.1 });
    const result = parseAIResponse(text);

    // Validate all required fields exist
    for (const field of REQUIRED_FIELDS) {
      if (result[field] === undefined) {
        throw new Error(`AI response missing field: ${field}`);
      }
    }

    // Clamp all scores
    result.overall_score = clampScore(result.overall_score);
    result.keyword_score = clampScore(result.keyword_score);
    result.section_score = clampScore(result.section_score);
    result.readability_score = clampScore(result.readability_score);

    // Sanitize arrays — ensure they contain only strings
    result.matched_keywords = (result.matched_keywords || [])
      .filter(k => typeof k === 'string').slice(0, 15);
    result.missing_keywords = (result.missing_keywords || [])
      .filter(k => typeof k === 'string').slice(0, 10);
    result.suggestions = (result.suggestions || [])
      .filter(s => s && typeof s.issue === 'string').slice(0, 5);
    result.quick_fixes = (result.quick_fixes || [])
      .filter(f => f && typeof f.before === 'string').slice(0, 3);

    return successResponse(origin, result);

  } catch (err) {
    console.error('[ats-score] error:', err.message.slice(0, 200));
    const isTimeout = err.message.includes('timed out');
    return errorResponse(
      origin,
      isTimeout ? 504 : 500,
      isTimeout
        ? 'Analysis timed out. Please try again.'
        : 'Analysis failed. Please try again.'
    );
  }
};
