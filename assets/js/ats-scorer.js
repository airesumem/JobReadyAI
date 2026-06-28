/**
 * JobReady AI — ATS Resume Scorer Module
 * UI, AI integration, PDF report, copy suggestions, retry.
 *
 * Fixes:
 * - retry button on error
 * - copy suggestions to clipboard
 * - loadInt cleared on both success and error
 * - error state shown in dedicated UI element (not toast only)
 * - timestamp shown on results
 * - PDF.js loaded lazily
 */

'use strict';

let _atsResult   = null;
let _lastResume  = '';
let _lastJD      = '';

// ── Init ───────────────────────────────────────────────────
function initATSScorer() {
  const pdfInput = document.getElementById('resumePdfInput');
  if (pdfInput) {
    pdfInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.type !== 'application/pdf') {
        showToast('Please upload a PDF file.', 'error');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast('File too large. Maximum size is 5MB.', 'error');
        return;
      }
      showToast('Reading PDF...', 'info', 2500);
      try {
        const text = await _extractPDFText(file);
        const ta = document.getElementById('resumeTextInput');
        if (ta) {
          ta.value = text;
          updateCharCount('resumeTextInput', 'resumeCharCount', 15000);
        }
        showToast('PDF loaded ✓', 'success', 2000);
      } catch {
        showToast('Could not read PDF text. Please paste your resume instead.', 'error', 4000);
      }
    });
  }

  // Drag and drop
  const dropZone = document.getElementById('atsDropZone');
  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('drag-over');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.getElementById('resumePdfInput');
        if (input) {
          input.files = dt.files;
          input.dispatchEvent(new Event('change'));
        }
      }
    });
  }
}

// ── PDF text extraction ─────────────────────────────────────
async function _extractPDFText(file) {
  if (!window.pdfjsLib) throw new Error('PDF.js not available');
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pages = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map(item => item.str).join(' '));
  }

  return pages.join('\n').trim();
}

// ── Score ──────────────────────────────────────────────────
async function runATSScore() {
  const resumeText = document.getElementById('resumeTextInput')?.value.trim() || '';
  const jdText     = document.getElementById('jdTextInput')?.value.trim() || '';

  // Validate
  if (!resumeText) {
    showToast('Please paste your resume text or upload a PDF.', 'error');
    document.getElementById('resumeTextInput')?.focus();
    return;
  }
  if (resumeText.length < 100) {
    showToast('Resume seems too short. Please paste your complete resume.', 'error');
    return;
  }
  if (!jdText) {
    showToast('Please paste the job description.', 'error');
    document.getElementById('jdTextInput')?.focus();
    return;
  }
  if (jdText.length < 50) {
    showToast('Job description seems too short. Please paste the full description.', 'error');
    return;
  }

  // Check usage
  const allowed = await checkUsage('ats_scorer');
  if (!allowed) return;

  // Save inputs for retry
  _lastResume = resumeText;
  _lastJD     = jdText;

  _setATSState('loading');

  try {
    const res = await fetch('/.netlify/functions/ats-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resumeText, jobDescription: jdText })
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server error ${res.status}`);
    }

    _atsResult = await res.json();
    await recordUsage('ats_scorer');

    _renderResults(_atsResult);
    _setATSState('results');
    updateATSUsageIndicator();

  } catch (err) {
    const msg = err.message || 'Analysis failed. Please try again.';
    _showATSError(msg);
    _setATSState('error');
  }
}

async function retryATSScore() {
  if (!_lastResume || !_lastJD) {
    _setATSState('idle');
    return;
  }
  // Re-populate inputs
  const resumeEl = document.getElementById('resumeTextInput');
  const jdEl     = document.getElementById('jdTextInput');
  if (resumeEl) { resumeEl.value = _lastResume; updateCharCount('resumeTextInput','resumeCharCount',15000); }
  if (jdEl)     { jdEl.value     = _lastJD;     updateCharCount('jdTextInput','jdCharCount',10000); }

  await runATSScore();
}

// ── Render Results ─────────────────────────────────────────
function _renderResults(r) {
  const score      = r.overall_score;
  const scoreColor = score >= 71 ? '#22C55E' : score >= 41 ? '#F59E0B' : '#EF4444';
  const scoreLabel = score >= 71 ? 'Good Match ✓' : score >= 41 ? 'Needs Work' : 'Poor Match';

  // Score number and ring
  const numEl = document.getElementById('atsScoreNum');
  const lblEl = document.getElementById('atsScoreLabel');
  if (numEl) { numEl.textContent = score; numEl.style.color = scoreColor; }
  if (lblEl) { lblEl.textContent = scoreLabel; lblEl.style.color = scoreColor; }

  // Animate SVG ring
  const circumference = 2 * Math.PI * 55; // r=55
  const offset = circumference - (score / 100) * circumference;
  const ring = document.getElementById('atsScoreRing');
  if (ring) {
    ring.style.stroke = scoreColor;
    // Delay so CSS transition fires
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { ring.style.strokeDashoffset = offset; });
    });
  }

  // Summary
  const sumEl = document.getElementById('atsSummary');
  if (sumEl) sumEl.textContent = r.summary || '';

  // Timestamp
  const tsEl = document.getElementById('atsTimestamp');
  if (tsEl) {
    tsEl.textContent = 'Generated ' + new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit', minute: '2-digit', hour12: true
    });
  }

  // Sub scores
  _renderSubScore('kwScore',   r.keyword_score);
  _renderSubScore('secScore',  r.section_score);
  _renderSubScore('readScore', r.readability_score);

  // Matched keywords
  const matchedEl = document.getElementById('matchedKeywords');
  if (matchedEl) {
    matchedEl.innerHTML = (r.matched_keywords || []).length
      ? r.matched_keywords.map(k => `<span class="kw-chip found" title="${_esc(k)}">✓ ${_esc(k)}</span>`).join('')
      : '<span style="color:var(--gray);font-size:0.85rem">No keywords matched</span>';
  }

  // Missing keywords
  const missingEl = document.getElementById('missingKeywords');
  if (missingEl) {
    missingEl.innerHTML = (r.missing_keywords || []).length
      ? r.missing_keywords.map(k => `<span class="kw-chip missing" title="${_esc(k)}">✗ ${_esc(k)}</span>`).join('')
      : '<span style="color:var(--green);font-size:0.85rem">✓ No critical keywords missing!</span>';
  }

  // Section checklist
  const checks = [
    { key:'has_summary',    label:'Summary'    },
    { key:'has_experience', label:'Experience' },
    { key:'has_skills',     label:'Skills'     },
    { key:'has_education',  label:'Education'  },
    { key:'has_contact',    label:'Contact'    }
  ];
  const checkEl = document.getElementById('atsSectionCheck');
  if (checkEl) {
    const sf = r.section_feedback || {};
    checkEl.innerHTML = checks.map(c =>
      `<div class="section-check ${sf[c.key] ? 'ok' : 'missing'}" aria-label="${c.label}: ${sf[c.key] ? 'present' : 'missing'}">
        ${sf[c.key] ? '✓' : '✗'} ${c.label}
      </div>`
    ).join('');
  }

  // Suggestions
  const sugEl = document.getElementById('atsSuggestions');
  if (sugEl) {
    sugEl.innerHTML = (r.suggestions || []).map((s, i) => `
      <div class="suggestion-card">
        <div class="sug-header">
          <span class="sug-num" aria-hidden="true">${i + 1}</span>
          <span class="sug-priority ${(s.priority||'medium').toLowerCase()}">${_esc(s.priority||'Medium')}</span>
          <button class="btn-copy-sug" onclick="copySuggestion(${i})" aria-label="Copy suggestion ${i+1}">
            📋 Copy
          </button>
        </div>
        <div class="sug-issue">⚠️ ${_esc(s.issue)}</div>
        <div class="sug-fix">💡 ${_esc(s.fix)}</div>
      </div>`).join('');
  }

  // Quick fixes
  const fixEl = document.getElementById('atsQuickFixes');
  if (fixEl) {
    fixEl.innerHTML = (r.quick_fixes || []).map(f => `
      <div class="quickfix-card">
        <div class="qf-before"><span class="qf-badge before">Before</span>${_esc(f.before)}</div>
        <div class="qf-arrow" aria-hidden="true">↓</div>
        <div class="qf-after"><span class="qf-badge after">After</span>${_esc(f.after)}</div>
      </div>`).join('');
  }
}

function _renderSubScore(id, score) {
  const el = document.getElementById(id);
  if (!el) return;
  const color = score >= 71 ? '#22C55E' : score >= 41 ? '#F59E0B' : '#EF4444';
  el.innerHTML = `
    <div class="sub-score-bar" role="progressbar" aria-valuenow="${score}" aria-valuemax="100">
      <div class="sub-score-fill" style="width:0%;background:${color}"
        data-target="${score}"></div>
    </div>
    <span class="sub-score-num" style="color:${color}">${score}</span>`;
  // Animate bar
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      el.querySelector('.sub-score-fill').style.cssText +=
        `;width:${score}%;transition:width 0.9s ease`;
    });
  });
}

// ── State management ───────────────────────────────────────
function _setATSState(state) {
  const idle    = document.getElementById('atsIdle');
  const loading = document.getElementById('atsLoading');
  const error   = document.getElementById('atsError');
  const results = document.getElementById('atsResults');
  const btn     = document.getElementById('atsScoreBtn');

  if (idle)    idle.style.display    = state === 'idle'    ? 'block' : 'none';
  if (loading) loading.style.display = state === 'loading' ? 'flex'  : 'none';
  if (error)   error.style.display   = state === 'error'   ? 'block' : 'none';
  if (results) results.style.display = state === 'results' ? 'block' : 'none';

  if (btn) {
    btn.disabled    = state === 'loading';
    btn.textContent = state === 'loading' ? '⏳ Analyzing...' : '⚡ Score My Resume';
  }
}

function _showATSError(msg) {
  const el = document.getElementById('atsErrorMsg');
  if (el) el.textContent = msg;
}

function resetATSScorer() {
  _atsResult  = null;
  const resumeEl = document.getElementById('resumeTextInput');
  const jdEl     = document.getElementById('jdTextInput');
  const pdfEl    = document.getElementById('resumePdfInput');
  if (resumeEl) { resumeEl.value = ''; updateCharCount('resumeTextInput','resumeCharCount',15000); }
  if (jdEl)     { jdEl.value     = ''; updateCharCount('jdTextInput','jdCharCount',10000); }
  if (pdfEl)    pdfEl.value = '';
  _setATSState('idle');
  window.scrollTo(0, 0);
}

// ── Clipboard ──────────────────────────────────────────────
function copySuggestion(index) {
  if (!_atsResult?.suggestions?.[index]) return;
  const s = _atsResult.suggestions[index];
  const text = `Issue: ${s.issue}\nFix: ${s.fix}`;
  _copyToClipboard(text, 'Suggestion copied!');
}

function copyAllSuggestions() {
  if (!_atsResult?.suggestions?.length) return;
  const text = _atsResult.suggestions
    .map((s, i) => `${i+1}. ${s.issue}\n   Fix: ${s.fix}`)
    .join('\n\n');
  _copyToClipboard(text, 'All suggestions copied!');
}

function _copyToClipboard(text, successMsg) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => showToast(successMsg, 'success', 2000))
      .catch(() => showToast('Could not copy. Please select and copy manually.', 'error'));
  } else {
    // Fallback for older browsers
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg, 'success', 2000);
  }
}

// ── PDF Report ─────────────────────────────────────────────
function downloadATSReport() {
  if (!_atsResult) return;
  const r = _atsResult;
  const score = r.overall_score;
  const scoreColor = score >= 71 ? '#22C55E' : score >= 41 ? '#F59E0B' : '#EF4444';

  const html = `<!DOCTYPE html><html lang="en"><head>
  <meta charset="UTF-8">
  <title>ATS Report — JobReady AI</title>
  <style>
    @page{margin:15mm 18mm}
    *{margin:0;padding:0;box-sizing:border-box;}
    body{font-family:Arial,sans-serif;color:#1a1a1a;font-size:11px;line-height:1.55;}
    .header{background:#0F172A;color:white;padding:16px 20px;margin-bottom:16px;}
    .header h1{font-size:16px;font-weight:900;margin-bottom:2px;}
    .header p{font-size:10px;color:#94A3B8;}
    .score-section{text-align:center;margin-bottom:20px;}
    .big-score{font-size:56px;font-weight:900;color:${scoreColor};line-height:1;}
    .score-label{font-size:12px;color:${scoreColor};font-weight:700;margin-top:4px;}
    .sub-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:20px;}
    .sub-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px;text-align:center;}
    .sub-num{font-size:18px;font-weight:800;color:#3B82F6;}
    .sub-lbl{font-size:9px;color:#64748B;margin-top:2px;text-transform:uppercase;letter-spacing:0.05em;}
    h2{font-size:10px;font-weight:800;color:#3B82F6;text-transform:uppercase;
      letter-spacing:0.1em;margin:16px 0 8px;border-bottom:1px solid #e2e8f0;padding-bottom:4px;}
    .summary{background:#f8fafc;border-left:3px solid #3B82F6;padding:10px;
      border-radius:0 6px 6px 0;font-size:11px;line-height:1.6;margin-bottom:16px;}
    .kw{display:inline-block;padding:3px 8px;border-radius:4px;font-size:9px;font-weight:700;margin:2px;}
    .kw.found{background:#dcfce7;color:#166534;}
    .kw.miss{background:#fee2e2;color:#991b1b;}
    .sug{background:#f8fafc;border-left:3px solid #3B82F6;padding:8px 10px;
      margin:6px 0;border-radius:0 4px 4px 0;}
    .sug-issue{color:#64748B;font-size:10px;margin-bottom:3px;}
    .sug-fix{color:#1a1a1a;font-size:11px;font-weight:500;}
    .pri{display:inline-block;font-size:8px;font-weight:800;padding:1px 5px;
      border-radius:3px;margin-left:6px;text-transform:uppercase;}
    .pri.high{background:#fee2e2;color:#991b1b;}
    .pri.medium{background:#fef3c7;color:#92400e;}
    .pri.low{background:#dcfce7;color:#166534;}
    .qf{background:#f8fafc;padding:8px;margin:6px 0;border-radius:4px;}
    .qf-b{color:#991b1b;margin-bottom:4px;}
    .qf-a{color:#166534;}
    .badge{display:inline-block;font-size:7px;font-weight:800;padding:1px 4px;
      border-radius:2px;margin-right:4px;text-transform:uppercase;}
    .badge.b{background:#fee2e2;color:#991b1b;}
    .badge.a{background:#dcfce7;color:#166534;}
    .footer{margin-top:20px;text-align:center;color:#94A3B8;font-size:9px;
      border-top:1px solid #e2e8f0;padding-top:10px;}
  </style>
  </head><body>
  <div class="header">
    <h1>⚡ JobReady AI — ATS Resume Analysis</h1>
    <p>Generated ${new Date().toLocaleString('en-IN')} · jobreadyai.com</p>
  </div>
  <div class="score-section">
    <div class="big-score">${score}</div>
    <div class="score-label">${score >= 71 ? '✅ Good Match' : score >= 41 ? '⚠️ Needs Improvement' : '❌ Poor Match'}</div>
  </div>
  <div class="sub-grid">
    <div class="sub-card"><div class="sub-num">${r.keyword_score}</div><div class="sub-lbl">Keyword Match</div></div>
    <div class="sub-card"><div class="sub-num">${r.section_score}</div><div class="sub-lbl">Section Score</div></div>
    <div class="sub-card"><div class="sub-num">${r.readability_score}</div><div class="sub-lbl">Readability</div></div>
  </div>
  <div class="summary">${_esc(r.summary)}</div>
  <h2>✅ Matched Keywords</h2>
  <div>${(r.matched_keywords||[]).map(k=>`<span class="kw found">✓ ${_esc(k)}</span>`).join('')||'None matched'}</div>
  <h2>❌ Missing Keywords — Add These</h2>
  <div>${(r.missing_keywords||[]).map(k=>`<span class="kw miss">✗ ${_esc(k)}</span>`).join('')||'None missing'}</div>
  <h2>💡 Improvement Suggestions</h2>
  ${(r.suggestions||[]).map((s,i)=>`
    <div class="sug">
      <div class="sug-issue">${i+1}. ${_esc(s.issue)}<span class="pri ${(s.priority||'medium').toLowerCase()}">${_esc(s.priority||'Medium')}</span></div>
      <div class="sug-fix">→ ${_esc(s.fix)}</div>
    </div>`).join('')}
  <h2>✏️ Quick Fixes</h2>
  ${(r.quick_fixes||[]).map(f=>`
    <div class="qf">
      <div class="qf-b"><span class="badge b">Before</span>${_esc(f.before)}</div>
      <div class="qf-a"><span class="badge a">After</span>${_esc(f.after)}</div>
    </div>`).join('')}
  <div class="footer">
    Powered by JobReady AI · jobreadyai.com<br>
    This report is for personal use only.
  </div>
  </body></html>`;

  const w = window.open('', '_blank');
  if (!w) { showToast('Please allow popups to download the report.', 'warning'); return; }
  w.document.write(html);
  w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 600);
}

// ── Helpers ────────────────────────────────────────────────
function _esc(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#039;');
}
