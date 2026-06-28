/**
 * JobReady AI — Provider Abstraction Layer
 * Switch between AI providers without touching application code.
 * 
 * Usage (from Netlify functions only — never frontend):
 *   const ai = require('./aiProvider');
 *   const text = await ai.complete(prompt, { maxTokens: 2000 });
 */

const PROVIDERS = {
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    authHeader: () => 'Bearer ' + process.env.OPENROUTER_API_KEY,
    defaultModel: 'openrouter/auto',
    visionModel: 'google/gemini-2.0-flash-exp:free',
    buildBody: (messages, model, maxTokens, temperature) => ({
      model,
      messages,
      max_tokens: maxTokens,
      temperature
    }),
    extractText: (data) => data.choices?.[0]?.message?.content || ''
  },
  claude: {
    url: 'https://api.anthropic.com/v1/messages',
    authHeader: () => 'Bearer ' + process.env.ANTHROPIC_API_KEY,
    defaultModel: 'claude-sonnet-4-6',
    visionModel: 'claude-sonnet-4-6',
    buildBody: (messages, model, maxTokens, temperature) => ({
      model,
      messages,
      max_tokens: maxTokens,
      temperature
    }),
    extractText: (data) => data.content?.[0]?.text || ''
  },
  gemini: {
    url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
    authHeader: () => null, // key in URL
    defaultModel: 'gemini-2.0-flash',
    visionModel: 'gemini-2.0-flash',
    buildBody: (messages, model, maxTokens, temperature) => ({
      contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: maxTokens, temperature }
    }),
    extractText: (data) => data.candidates?.[0]?.content?.parts?.[0]?.text || ''
  }
};

// Active provider — change this env var to switch: OPENROUTER | CLAUDE | GEMINI
const getActiveProvider = () => {
  const name = (process.env.AI_PROVIDER || 'openrouter').toLowerCase();
  return PROVIDERS[name] || PROVIDERS.openrouter;
};

/**
 * Complete a text prompt.
 * @param {string} prompt
 * @param {object} opts - { maxTokens, temperature, systemPrompt }
 * @returns {Promise<string>} - The AI response text
 */
async function complete(prompt, opts = {}) {
  const provider = getActiveProvider();
  const { maxTokens = 3000, temperature = 0.3, systemPrompt = null } = opts;

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: prompt });

  const headers = { 'Content-Type': 'application/json' };
  const auth = provider.authHeader();
  if (auth) headers['Authorization'] = auth;

  // OpenRouter extra headers
  if (process.env.AI_PROVIDER === 'openrouter' || !process.env.AI_PROVIDER) {
    headers['HTTP-Referer'] = process.env.SITE_URL || 'https://jobreadyai.com';
    headers['X-Title'] = 'JobReady AI';
  }
  // Claude extra headers
  if (process.env.AI_PROVIDER === 'claude') {
    headers['anthropic-version'] = '2023-06-01';
    delete headers['Authorization'];
    headers['x-api-key'] = process.env.ANTHROPIC_API_KEY;
  }

  const res = await fetch(provider.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(provider.buildBody(messages, provider.defaultModel, maxTokens, temperature))
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`AI provider error ${res.status}: ${err}`);
  }

  const data = await res.json();
  const text = provider.extractText(data);
  if (!text) throw new Error('Empty response from AI provider');
  return text;
}

/**
 * Complete with a file/image (vision).
 * Currently only supported via OpenRouter / Gemini.
 */
async function completeWithFile(prompt, fileData, fileType, opts = {}) {
  const { maxTokens = 3000, temperature = 0.3 } = opts;

  // For now always use OpenRouter for vision (Gemini free model)
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + process.env.OPENROUTER_API_KEY,
    'HTTP-Referer': process.env.SITE_URL || 'https://jobreadyai.com',
    'X-Title': 'JobReady AI'
  };

  const messages = [{
    role: 'user',
    content: [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: `data:${fileType};base64,${fileData}` } }
    ]
  }];

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: 'google/gemini-2.0-flash-exp:free',
      messages,
      max_tokens: maxTokens,
      temperature
    })
  });

  if (!res.ok) throw new Error(`Vision provider error: ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

module.exports = { complete, completeWithFile };
