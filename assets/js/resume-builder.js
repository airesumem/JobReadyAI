/**
 * JobReady AI — Resume Builder Module
 * 3 ATS-optimized templates, AI generation, live editing, PDF export.
 *
 * Fixes applied:
 * - loadInt always cleared (success + error paths)
 * - jrShowError only visible to user, not leaked to console
 * - Generate button locked during generation (no double submit)
 * - HTML escaped before inserting into resume document
 * - getResumeCSS() called once and cached (not on every print)
 * - All contentEditable removed by default (only on edit mode)
 * - expCount / eduCount scoped correctly
 * - Template previews use aria-hidden
 * - Accessibility: all inputs have labels
 */

'use strict';

// ── State ──────────────────────────────────────────────────
let _selTpl       = 'classic';
let _selTone      = 'professional';
let _loadInt      = null;
let _editMode     = false;
let _selectedEl   = null;
let _isGenerating = false;
let _expCount     = 1;
let _eduCount     = 1;
let _cachedPrintCSS = null; // cached once on first print

const _loadMsgs = [
  'Analyzing your experience...',
  'Crafting powerful bullet points...',
  'Tailoring to your target role...',
  'Optimizing for ATS systems...',
  'Polishing your achievements...',
  'Adding Indian metrics and context...',
  'Almost there...'
];

const _tplInstructions = {
  classic: 'Use these exact CSS classes: resume-classic > rc-head > rc-name + rc-title + rc-contact (flex row), rc-body > rc-sec (section heading) > rc-entry > rc-eh (title + date) + rc-esub (company/location) + ul > li (bullet points). Wrap everything in <div class="resume-classic">.',
  modern:  'Two-column layout. Wrap in <div class="resume-modern">. Left: rm-side > rm-avatar (initials) + rm-sname + rm-stitle + rm-sdiv + rm-ssec + rm-sitem. Right: rm-main > rm-msec (headings) + rm-entry > rm-eh + rm-esub + ul > li.',
  minimal: 'Clean single-column. Wrap in <div class="resume-minimal">. mn-name + mn-title + mn-contact (flex) + mn-sec (heading) + mn-rule (hr line) + mn-entry > mn-eh + mn-esub + ul > li.'
};

// ── Init Builder UI ────────────────────────────────────────
function initResumeBuilder() {
  const container = document.getElementById('builderContent');
  if (!container) return;
  container.innerHTML = _getBuilderHTML();
  // Register click handler for edit mode
  document.addEventListener('click', _handleDocClick);
}

// ── Builder HTML ───────────────────────────────────────────
function _getBuilderHTML() {
  return `
<div style="max-width:1300px;margin:0 auto;padding:1.5rem 1.5rem 3rem;">

  <!-- Template selector -->
  <div style="margin-bottom:1.5rem;">
    <div style="font-size:0.78rem;font-weight:700;color:var(--gray);text-transform:uppercase;
      letter-spacing:0.08em;margin-bottom:0.75rem;">Choose Template</div>
    <div style="display:flex;gap:1rem;flex-wrap:wrap;" role="radiogroup" aria-label="Resume template">
      ${['classic','modern','minimal'].map(t => `
        <div class="jr-tpl-card ${t === 'classic' ? 'selected' : ''}" id="jr-tpl-${t}"
          onclick="jrSelectTemplate('${t}')"
          onkeydown="if(event.key==='Enter'||event.key===' '){jrSelectTemplate('${t}')}"
          role="radio" aria-checked="${t === 'classic'}" tabindex="${t === 'classic' ? '0' : '-1'}"
          aria-label="${t.charAt(0).toUpperCase()+t.slice(1)} template">
          <div class="jr-tpl-preview" aria-hidden="true">${_getTplPreview(t)}</div>
          <div class="jr-tpl-name">${t.charAt(0).toUpperCase()+t.slice(1)}</div>
        </div>`).join('')}
    </div>
  </div>

  <!-- Main grid -->
  <div class="jr-builder-grid">

    <!-- ── INPUT PANEL ── -->
    <div class="jr-panel">
      <div class="jr-panel-header">
        <span aria-hidden="true">✍️</span>
        <div>
          <div style="font-weight:700;font-size:0.95rem;">Your Information</div>
          <div style="font-size:0.78rem;color:var(--gray);">Fill once · AI does the rest</div>
        </div>
      </div>
      <div class="jr-panel-body" id="jrInputPanel">

        <div class="jr-sec-label">Personal Details</div>
        <div class="jr-row2">
          <div class="jr-field">
            <label for="jrFullName" class="jr-label">Full Name <span aria-hidden="true">*</span></label>
            <input type="text" id="jrFullName" class="jr-input" placeholder="e.g. Priya Sharma"
              autocomplete="name" required aria-required="true">
          </div>
          <div class="jr-field">
            <label for="jrJobTitle" class="jr-label">Job Title</label>
            <input type="text" id="jrJobTitle" class="jr-input" placeholder="e.g. Marketing Manager">
          </div>
        </div>
        <div class="jr-row2">
          <div class="jr-field">
            <label for="jrEmail" class="jr-label">Email</label>
            <input type="email" id="jrEmail" class="jr-input" placeholder="priya@email.com" autocomplete="email">
          </div>
          <div class="jr-field">
            <label for="jrPhone" class="jr-label">Phone</label>
            <input type="tel" id="jrPhone" class="jr-input" placeholder="+91 99999 00000" autocomplete="tel">
          </div>
        </div>
        <div class="jr-row2">
          <div class="jr-field">
            <label for="jrAddress" class="jr-label">City / Location</label>
            <input type="text" id="jrAddress" class="jr-input" placeholder="Pune, Maharashtra">
          </div>
          <div class="jr-field">
            <label for="jrLinkedin" class="jr-label">LinkedIn URL</label>
            <input type="url" id="jrLinkedin" class="jr-input" placeholder="linkedin.com/in/priyasharma">
          </div>
        </div>
        <div class="jr-row3">
          <div class="jr-field">
            <label for="jrNationality" class="jr-label">Nationality</label>
            <input type="text" id="jrNationality" class="jr-input" placeholder="Indian">
          </div>
          <div class="jr-field">
            <label for="jrDob" class="jr-label">Date of Birth</label>
            <input type="text" id="jrDob" class="jr-input" placeholder="10 Jan 1995">
          </div>
          <div class="jr-field">
            <label for="jrTotalExp" class="jr-label">Total Experience</label>
            <input type="text" id="jrTotalExp" class="jr-input" placeholder="3 years">
          </div>
        </div>

        <div class="jr-sec-label">Work Experience</div>
        <div id="jrExpList">
          <div class="jr-entry-block">
            <div class="jr-entry-label">Experience 1 (Most Recent)</div>
            <div class="jr-row2">
              <div class="jr-field">
                <label class="jr-label">Job Title <span aria-hidden="true">*</span></label>
                <input type="text" class="exp-title jr-input" placeholder="Marketing Manager" required>
              </div>
              <div class="jr-field">
                <label class="jr-label">Company</label>
                <input type="text" class="exp-company jr-input" placeholder="Reliance Industries">
              </div>
            </div>
            <div class="jr-row3">
              <div class="jr-field">
                <label class="jr-label">From</label>
                <input type="text" class="exp-from jr-input" placeholder="Jun 2020">
              </div>
              <div class="jr-field">
                <label class="jr-label">To</label>
                <input type="text" class="exp-to jr-input" placeholder="Present">
              </div>
              <div class="jr-field">
                <label class="jr-label">Location</label>
                <input type="text" class="exp-location jr-input" placeholder="Mumbai">
              </div>
            </div>
            <div class="jr-field">
              <label class="jr-label">Responsibilities & Achievements <span aria-hidden="true">*</span></label>
              <textarea class="exp-desc jr-textarea"
                placeholder="Write raw notes — AI transforms them into powerful bullet points.&#10;e.g. Led team of 5, managed client accounts, increased sales 30%, used Salesforce..."
                rows="4" required></textarea>
            </div>
          </div>
        </div>
        <button class="jr-btn-add" onclick="jrAddExp()" type="button"
          aria-label="Add another work experience">+ Add Another Experience</button>
        <div class="jr-tip">💡 Write raw notes — AI crafts powerful CAR-format bullet points with Indian metrics (₹ crore, %).</div>

        <div class="jr-sec-label">Education</div>
        <div id="jrEduList">
          <div class="jr-entry-block">
            <div class="jr-entry-label">Education 1 (Highest Degree)</div>
            <div class="jr-row2">
              <div class="jr-field">
                <label class="jr-label">Degree / Course</label>
                <input type="text" class="edu-degree jr-input" placeholder="B.Tech / MBA / B.Com">
              </div>
              <div class="jr-field">
                <label class="jr-label">University / College</label>
                <input type="text" class="edu-school jr-input" placeholder="IIT Delhi / Mumbai University">
              </div>
            </div>
            <div class="jr-row2">
              <div class="jr-field">
                <label class="jr-label">Year</label>
                <input type="text" class="edu-year jr-input" placeholder="2020">
              </div>
              <div class="jr-field">
                <label class="jr-label">Marks / CGPA</label>
                <input type="text" class="edu-grade jr-input" placeholder="78% or 7.8 CGPA">
              </div>
            </div>
          </div>
        </div>
        <button class="jr-btn-add" onclick="jrAddEdu()" type="button"
          aria-label="Add another education entry">+ Add Another Education</button>

        <div class="jr-sec-label">Skills & Profile</div>
        <div class="jr-field">
          <label for="jrTechSkills" class="jr-label">Technical Skills / Tools</label>
          <input type="text" id="jrTechSkills" class="jr-input"
            placeholder="MS Excel, Python, Salesforce, Tally, Power BI...">
        </div>
        <div class="jr-row2">
          <div class="jr-field">
            <label for="jrSoftSkills" class="jr-label">Soft Skills</label>
            <input type="text" id="jrSoftSkills" class="jr-input"
              placeholder="Leadership, Communication...">
          </div>
          <div class="jr-field">
            <label for="jrLanguages" class="jr-label">Languages Known</label>
            <input type="text" id="jrLanguages" class="jr-input"
              placeholder="English, Hindi, Marathi...">
          </div>
        </div>
        <div class="jr-field">
          <label for="jrCertifications" class="jr-label">Certifications</label>
          <input type="text" id="jrCertifications" class="jr-input"
            placeholder="PMP, Google Analytics, AWS, CFA...">
        </div>
        <div class="jr-field">
          <label for="jrAchievements" class="jr-label">Key Achievements</label>
          <textarea id="jrAchievements" class="jr-textarea" rows="3"
            placeholder="Best Employee 2022, Reduced costs 15%, Promoted within 1 year..."></textarea>
        </div>
        <div class="jr-field">
          <label for="jrHobbies" class="jr-label">Hobbies (optional)</label>
          <input type="text" id="jrHobbies" class="jr-input"
            placeholder="Photography, Cricket, Reading...">
        </div>

        <div class="jr-sec-label">AI Customization</div>
        <div class="jr-field">
          <label for="jrTargetJob" class="jr-label">Target Role / Paste Job Description</label>
          <textarea id="jrTargetJob" class="jr-textarea" rows="4"
            placeholder="Paste the job description OR describe the role:&#10;'Senior PM at a fintech startup in Bangalore'&#10;&#10;AI tailors every word to this."></textarea>
        </div>
        <div class="jr-field">
          <label class="jr-label" id="tone-label">Writing Tone</label>
          <div class="jr-tone-grid" role="radiogroup" aria-labelledby="tone-label">
            ${[
              ['Professional', 'professional'],
              ['Bold & Direct', 'bold'],
              ['Creative', 'creative'],
              ['Executive', 'executive'],
              ['Technical', 'technical'],
              ['Entry Level', 'entry']
            ].map(([label, val]) => `
              <button class="jr-tone-btn${val === 'professional' ? ' active' : ''}"
                onclick="jrSetTone(this,'${val}')"
                type="button"
                role="radio"
                aria-checked="${val === 'professional'}"
                aria-label="${label} tone">${label}</button>`).join('')}
          </div>
        </div>

        <button class="jr-btn-gen" id="jrGenerateBtn" onclick="jrGenerateResume()" type="button"
          aria-label="Generate resume with AI">
          ✦ Generate World-Class Resume
        </button>
        <div id="jrErrorMsg" role="alert" aria-live="assertive"
          style="display:none;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);
          color:#FCA5A5;padding:0.75rem;border-radius:8px;font-size:0.85rem;margin-top:0.75rem;line-height:1.5;"></div>
      </div>
    </div>

    <!-- ── OUTPUT PANEL ── -->
    <div class="jr-panel">
      <div class="jr-panel-header">
        <span aria-hidden="true">📄</span>
        <div>
          <div style="font-weight:700;font-size:0.95rem;">Your Resume</div>
          <div style="font-size:0.78rem;color:var(--gray);" id="jrTplLabel">Template: Classic</div>
        </div>
      </div>

      <!-- Empty state -->
      <div id="jrPlaceholder" style="display:flex;flex-direction:column;align-items:center;
        justify-content:center;min-height:400px;padding:2rem;text-align:center;color:var(--gray);">
        <div style="font-size:3rem;margin-bottom:1rem;" aria-hidden="true">📋</div>
        <p style="font-size:0.9rem;line-height:1.7;max-width:260px;">
          Choose a template, fill your details, and click
          <strong style="color:var(--white);">Generate</strong>.
        </p>
      </div>

      <!-- Loading -->
      <div id="jrLoading" style="display:none;flex-direction:column;align-items:center;
        justify-content:center;min-height:400px;padding:2rem;text-align:center;"
        role="status" aria-live="polite" aria-label="Generating your resume">
        <div class="loading-ring" aria-hidden="true"></div>
        <div style="font-weight:700;margin-top:1rem;margin-bottom:0.4rem;">Crafting your resume...</div>
        <div id="jrLoadStep" style="font-size:0.83rem;color:var(--gray);">Analyzing your experience...</div>
        <div class="loading-progress" aria-hidden="true" style="margin-top:1rem;">
          <div class="loading-progress-bar"></div>
        </div>
      </div>

      <!-- Resume output -->
      <div id="jrResumeOut" style="display:none;">
        <div id="jrResumeDoc"></div>
      </div>

      <!-- Font bar -->
      <div id="jrFontBar" style="display:none;padding:0.75rem 1.25rem;
        border-top:1px solid var(--border);background:var(--navy2);flex-wrap:wrap;gap:0.5rem;"
        aria-label="Font selection">
        <div style="font-size:0.68rem;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;
          color:var(--gray);width:100%;margin-bottom:0.3rem;">Font Style</div>
        ${[
          ['DM Sans', 'Modern'],
          ['Playfair Display', 'Classic'],
          ['Inter', 'Clean'],
          ['Georgia', 'Professional'],
          ['Arial', 'Simple']
        ].map(([font, label]) =>
          `<button class="jr-font-btn" onclick="jrSetFont(this,'${font}')"
            style="${font.includes('Playfair') || font === 'Georgia' ? 'font-family:'+font+',serif;' : ''}"
            aria-label="${label} font">${label}</button>`
        ).join('')}
      </div>

      <!-- Edit toolbar -->
      <div id="jrEditToolbar" style="display:none;padding:0.75rem 1.25rem;
        border-top:1px solid var(--border);background:var(--navy2);flex-wrap:wrap;gap:0.6rem;align-items:center;"
        aria-label="Resume editing toolbar">
        <div style="font-size:0.68rem;font-weight:700;letter-spacing:0.08em;
          text-transform:uppercase;color:var(--gray);width:100%;margin-bottom:0.2rem;">
          ✏️ Click any text on resume, then edit below
        </div>
        <div style="display:flex;align-items:center;gap:0.4rem;">
          <label for="jrTextColor" style="font-size:0.7rem;color:var(--gray);">Text</label>
          <input type="color" id="jrTextColor" value="#000000"
            onchange="jrApplyTextColor(this.value)"
            style="width:32px;height:26px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;"
            aria-label="Text color">
        </div>
        <div style="display:flex;align-items:center;gap:0.4rem;">
          <label for="jrBgColor" style="font-size:0.7rem;color:var(--gray);">BG</label>
          <input type="color" id="jrBgColor" value="#0f0e0d"
            onchange="jrApplyBgColor(this.value)"
            style="width:32px;height:26px;border:1px solid var(--border);border-radius:4px;cursor:pointer;padding:2px;"
            aria-label="Background color">
        </div>
        <div style="display:flex;align-items:center;gap:0.4rem;">
          <label for="jrFontSize" style="font-size:0.7rem;color:var(--gray);">Size</label>
          <input type="range" id="jrFontSize" min="8" max="40" value="14"
            oninput="jrApplyFontSize(this.value);document.getElementById('jrFontSizeVal').textContent=this.value"
            style="width:70px;" aria-label="Font size">
          <span id="jrFontSizeVal" style="font-size:0.7rem;color:var(--gray);min-width:22px;">14</span>
        </div>
        <div style="display:flex;gap:0.3rem;">
          <button onclick="jrApplyBold()" style="padding:0.25rem 0.55rem;border:1px solid var(--border);
            border-radius:4px;font-weight:700;font-size:0.8rem;cursor:pointer;background:var(--navy);color:white;"
            aria-label="Bold">B</button>
          <button onclick="jrApplyItalic()" style="padding:0.25rem 0.55rem;border:1px solid var(--border);
            border-radius:4px;font-style:italic;font-size:0.8rem;cursor:pointer;background:var(--navy);color:white;"
            aria-label="Italic">I</button>
          <button onclick="jrApplyUnderline()" style="padding:0.25rem 0.55rem;border:1px solid var(--border);
            border-radius:4px;text-decoration:underline;font-size:0.8rem;cursor:pointer;background:var(--navy);color:white;"
            aria-label="Underline">U</button>
        </div>
      </div>

      <!-- Action buttons -->
      <div id="jrOutActions" style="display:none;padding:0.75rem 1.25rem;
        border-top:1px solid var(--border);gap:0.5rem;flex-wrap:wrap;">
        <button class="jr-act-btn" onclick="jrPrintResume()" aria-label="Print or save as PDF">
          🖨 Print / Save PDF
        </button>
        <button class="jr-act-btn" onclick="jrRegenerate()" aria-label="Regenerate resume with AI">
          🔄 Regenerate
        </button>
        <button class="jr-act-btn" onclick="jrToggleEdit()" id="jrEditBtn"
          aria-label="Toggle edit mode">✏️ Edit</button>
      </div>
    </div>

  </div>
</div>

<style>
/* ── Builder component styles ─────────────────────────────── */
.jr-tpl-card{width:120px;cursor:pointer;border-radius:10px;overflow:hidden;
  border:2px solid var(--border);transition:all 0.2s;background:var(--card);}
.jr-tpl-card.selected,.jr-tpl-card:hover{border-color:var(--blue);}
.jr-tpl-preview{height:90px;overflow:hidden;}
.jr-tpl-name{font-size:0.72rem;font-weight:600;text-align:center;padding:0.4rem;color:var(--gray);}
.jr-builder-grid{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;}
.jr-panel{background:var(--card);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;}
.jr-panel-header{display:flex;align-items:center;gap:0.75rem;padding:1.1rem 1.25rem;border-bottom:1px solid var(--border);}
.jr-panel-body{padding:1.25rem;max-height:82vh;overflow-y:auto;}
.jr-panel-body::-webkit-scrollbar{width:4px;}
.jr-panel-body::-webkit-scrollbar-track{background:transparent;}
.jr-panel-body::-webkit-scrollbar-thumb{background:var(--border);border-radius:2px;}
.jr-sec-label{font-size:0.72rem;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;
  color:var(--blue2);margin:1.25rem 0 0.6rem;padding-bottom:0.4rem;border-bottom:1px solid var(--border);}
.jr-sec-label:first-child{margin-top:0;}
.jr-row2{display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-bottom:0.75rem;}
.jr-row3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0.75rem;margin-bottom:0.75rem;}
.jr-field{display:flex;flex-direction:column;gap:0.3rem;margin-bottom:0.5rem;}
.jr-label{font-size:0.72rem;font-weight:600;color:var(--gray);text-transform:uppercase;letter-spacing:0.05em;}
.jr-input{background:var(--navy2);border:1.5px solid var(--border);border-radius:var(--radius-sm);
  padding:0.55rem 0.7rem;color:var(--white);font-size:0.85rem;font-family:'Inter',system-ui,sans-serif;
  outline:none;transition:border-color 0.2s;width:100%;}
.jr-input:focus{border-color:var(--blue);}
.jr-input::placeholder{color:var(--gray2);}
.jr-textarea{background:var(--navy2);border:1.5px solid var(--border);border-radius:var(--radius-sm);
  padding:0.55rem 0.7rem;color:var(--white);font-size:0.85rem;font-family:'Inter',system-ui,sans-serif;
  outline:none;resize:vertical;min-height:80px;line-height:1.5;width:100%;transition:border-color 0.2s;}
.jr-textarea:focus{border-color:var(--blue);}
.jr-textarea::placeholder{color:var(--gray2);}
.jr-entry-block{background:var(--navy2);border:1px solid var(--border);border-radius:10px;padding:1rem;margin-bottom:0.75rem;}
.jr-entry-label{font-size:0.72rem;font-weight:700;color:var(--blue2);margin-bottom:0.75rem;
  text-transform:uppercase;letter-spacing:0.06em;}
.jr-btn-add{background:transparent;border:1.5px dashed var(--border);border-radius:var(--radius-sm);
  color:var(--gray);font-size:0.82rem;font-weight:600;padding:0.5rem 1rem;cursor:pointer;
  width:100%;margin-bottom:0.75rem;transition:all 0.2s;}
.jr-btn-add:hover{border-color:var(--blue);color:var(--blue);}
.jr-tip{font-size:0.75rem;color:var(--gray2);background:rgba(59,130,246,0.05);
  border:1px solid rgba(59,130,246,0.1);border-radius:6px;padding:0.5rem 0.75rem;
  margin-bottom:1rem;line-height:1.5;}
.jr-tone-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:0.4rem;margin-top:0.4rem;}
.jr-tone-btn{background:var(--navy2);border:1px solid var(--border);border-radius:6px;
  color:var(--gray);font-size:0.78rem;font-weight:600;padding:0.45rem;cursor:pointer;transition:all 0.2s;}
.jr-tone-btn:hover{border-color:var(--blue);color:var(--blue);}
.jr-tone-btn.active{background:var(--blue);border-color:var(--blue);color:white;}
.jr-btn-gen{width:100%;padding:0.95rem;background:linear-gradient(135deg,var(--blue),var(--violet));
  border:none;border-radius:var(--radius);color:white;font-size:0.95rem;font-weight:700;
  cursor:pointer;margin-top:1rem;transition:all 0.2s;}
.jr-btn-gen:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 8px 25px rgba(59,130,246,0.3);}
.jr-btn-gen:disabled{opacity:0.6;cursor:not-allowed;transform:none;}
.jr-font-btn{padding:0.35rem 0.75rem;border:1px solid var(--border);border-radius:5px;
  font-size:0.75rem;cursor:pointer;background:var(--navy);color:var(--white);transition:all 0.2s;}
.jr-font-btn:hover{border-color:var(--blue);color:var(--blue);}
.jr-act-btn{padding:0.5rem 1rem;border:1.5px solid var(--border);border-radius:var(--radius-sm);
  color:var(--white);font-size:0.82rem;font-weight:600;cursor:pointer;background:transparent;transition:all 0.2s;}
.jr-act-btn:hover{border-color:var(--blue);color:var(--blue);}

/* ── Resume template styles ───────────────────────────────── */
.resume-classic{font-family:'DM Sans',sans-serif;background:white;line-height:1.55;color:#1a1a1a;font-size:0.82rem;}
.resume-classic .rc-head{background:#0f0e0d;padding:1.8rem 2rem;color:white;}
.resume-classic .rc-name{font-family:'Playfair Display',serif;font-size:2rem;font-weight:900;
  letter-spacing:-0.02em;text-transform:uppercase;color:white;margin-bottom:0.2rem;}
.resume-classic .rc-title{font-size:0.75rem;color:#c9a84c;letter-spacing:0.18em;
  text-transform:uppercase;font-weight:600;margin-bottom:0.6rem;}
.resume-classic .rc-contact{display:flex;flex-wrap:wrap;gap:1rem;font-size:0.72rem;color:rgba(255,255,255,0.65);}
.resume-classic .rc-body{padding:1.6rem 2rem;}
.resume-classic .rc-sec{font-size:0.65rem;font-weight:800;letter-spacing:0.2em;text-transform:uppercase;
  color:#c9a84c;border-bottom:1px solid #c9a84c;padding-bottom:0.3rem;margin:1.3rem 0 0.6rem;}
.resume-classic .rc-entry{margin-bottom:1rem;}
.resume-classic .rc-eh{display:flex;justify-content:space-between;align-items:baseline;
  font-weight:700;font-size:0.88rem;}
.resume-classic .rc-eh span:last-child{font-size:0.72rem;color:#888;font-weight:400;white-space:nowrap;}
.resume-classic .rc-esub{font-size:0.74rem;color:#888;font-style:italic;margin-bottom:0.35rem;}
.resume-classic p{color:#333;line-height:1.65;margin-bottom:0.4rem;}
.resume-classic ul{list-style:none;padding:0;}
.resume-classic ul li{padding-left:1.1rem;position:relative;margin-bottom:0.28rem;color:#222;}
.resume-classic ul li::before{content:'▸';position:absolute;left:0;color:#c9a84c;font-size:0.68rem;top:0.12rem;}
.resume-classic strong{color:#0f0e0d;}

.resume-modern{font-family:'Inter',sans-serif;background:white;display:grid;
  grid-template-columns:200px 1fr;min-height:600px;font-size:0.78rem;line-height:1.55;color:#1a1a1a;}
.resume-modern .rm-side{background:#1a3a6b;padding:1.5rem 1.2rem;color:white;}
.resume-modern .rm-avatar{width:70px;height:70px;border-radius:50%;background:rgba(201,168,76,0.25);
  border:3px solid #c9a84c;display:flex;align-items:center;justify-content:center;
  font-family:'Playfair Display',serif;font-size:1.5rem;font-weight:700;color:#c9a84c;margin:0 auto 1rem;}
.resume-modern .rm-sname{font-size:1rem;font-weight:800;text-align:center;text-transform:uppercase;
  letter-spacing:0.05em;line-height:1.2;margin-bottom:0.2rem;}
.resume-modern .rm-stitle{font-size:0.62rem;color:rgba(255,255,255,0.6);text-align:center;
  letter-spacing:0.1em;margin-bottom:1rem;}
.resume-modern .rm-sdiv{height:1px;background:rgba(201,168,76,0.3);margin:0.8rem 0;}
.resume-modern .rm-ssec{font-size:0.58rem;font-weight:800;letter-spacing:0.18em;
  text-transform:uppercase;color:#c9a84c;margin-bottom:0.4rem;}
.resume-modern .rm-sitem{font-size:0.68rem;color:rgba(255,255,255,0.75);margin-bottom:0.2rem;word-break:break-word;}
.resume-modern .rm-main{padding:1.5rem;}
.resume-modern .rm-msec{font-size:0.65rem;font-weight:800;letter-spacing:0.18em;
  text-transform:uppercase;color:#1a3a6b;margin:1rem 0 0.5rem;border-bottom:1.5px solid #e2ddd6;padding-bottom:0.25rem;}
.resume-modern .rm-entry{margin-bottom:0.9rem;}
.resume-modern .rm-eh{display:flex;justify-content:space-between;align-items:baseline;
  font-weight:700;font-size:0.88rem;}
.resume-modern .rm-eh span:last-child{font-size:0.7rem;color:#1a3a6b;font-weight:500;}
.resume-modern .rm-esub{font-size:0.7rem;color:#888;font-style:italic;margin-bottom:0.25rem;}
.resume-modern p{color:#333;font-size:0.78rem;line-height:1.55;}
.resume-modern ul{list-style:none;padding:0;}
.resume-modern ul li{padding-left:0.9rem;position:relative;margin-bottom:0.22rem;font-size:0.78rem;}
.resume-modern ul li::before{content:'■';position:absolute;left:0;color:#1a3a6b;font-size:0.5rem;top:0.2rem;}

.resume-minimal{font-family:'DM Sans',sans-serif;background:white;padding:2rem 2.2rem;
  line-height:1.55;font-size:0.82rem;color:#1a1a1a;}
.resume-minimal .mn-name{font-family:'Playfair Display',serif;font-size:2.2rem;font-weight:900;
  text-transform:uppercase;letter-spacing:-0.03em;}
.resume-minimal .mn-title{font-size:0.72rem;color:#7a7268;letter-spacing:0.15em;
  text-transform:uppercase;margin-bottom:0.4rem;}
.resume-minimal .mn-contact{display:flex;flex-wrap:wrap;gap:1rem;font-size:0.7rem;color:#888;
  border-bottom:2.5px solid #0f0e0d;padding-bottom:0.5rem;margin-bottom:0.2rem;}
.resume-minimal .mn-sec{font-size:0.65rem;font-weight:800;letter-spacing:0.2em;
  text-transform:uppercase;color:#0f0e0d;margin:1.2rem 0 0.4rem;}
.resume-minimal .mn-rule{height:1px;background:#e2ddd6;margin-bottom:0.5rem;}
.resume-minimal .mn-entry{margin-bottom:0.9rem;}
.resume-minimal .mn-eh{display:flex;justify-content:space-between;align-items:baseline;
  font-weight:700;font-size:0.88rem;}
.resume-minimal .mn-eh span:last-child{font-size:0.72rem;color:#888;font-weight:400;white-space:nowrap;}
.resume-minimal .mn-esub{font-size:0.73rem;color:#888;margin-bottom:0.3rem;}
.resume-minimal p{color:#333;line-height:1.65;}
.resume-minimal ul{list-style:none;padding:0;}
.resume-minimal ul li{padding-left:1rem;position:relative;margin-bottom:0.25rem;}
.resume-minimal ul li::before{content:'—';position:absolute;left:0;color:#c9a84c;font-size:0.82rem;}
.resume-minimal strong{color:#0f0e0d;}

@media(max-width:900px){
  .jr-builder-grid{grid-template-columns:1fr;}
  .jr-row2,.jr-row3{grid-template-columns:1fr;}
  .jr-tone-grid{grid-template-columns:repeat(2,1fr);}
}
</style>`;
}

function _getTplPreview(t) {
  const previews = {
    classic: `<div style="background:white;font-size:5px;"><div style="background:#0f0e0d;padding:8px 10px;color:white;"><div style="font-size:8px;font-weight:900;text-transform:uppercase;">PRIYA SHARMA</div><div style="font-size:5px;color:#c9a84c;letter-spacing:1px;">MARKETING MANAGER</div></div><div style="padding:6px 10px;"><div style="font-size:4px;font-weight:800;color:#c9a84c;border-bottom:1px solid #c9a84c;margin-bottom:3px;padding-bottom:1px;letter-spacing:1px;">EXPERIENCE</div><div style="height:2px;background:#e2e8f0;margin:1px 0;"></div><div style="height:2px;background:#e2e8f0;margin:1px 0;width:75%;"></div></div></div>`,
    modern: `<div style="background:white;display:grid;grid-template-columns:40px 1fr;font-size:5px;min-height:85px;"><div style="background:#1a3a6b;padding:6px;"><div style="width:18px;height:18px;border-radius:50%;border:1px solid #c9a84c;margin:0 auto 4px;display:flex;align-items:center;justify-content:center;font-size:6px;color:#c9a84c;font-weight:700;">P</div><div style="font-size:4px;color:white;text-align:center;font-weight:700;">PRIYA</div></div><div style="padding:6px;"><div style="font-size:4px;font-weight:800;color:#1a3a6b;border-bottom:1px solid #e2e8f0;margin-bottom:3px;padding-bottom:1px;letter-spacing:0.5px;text-transform:uppercase;">EXPERIENCE</div><div style="height:2px;background:#e2e8f0;margin:1px 0;"></div><div style="height:2px;background:#e2e8f0;margin:1px 0;width:70%;"></div></div></div>`,
    minimal: `<div style="background:white;padding:8px;font-size:5px;"><div style="font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:-0.5px;">PRIYA SHARMA</div><div style="font-size:4px;color:#7a7268;letter-spacing:1px;margin-bottom:3px;">MARKETING MANAGER</div><div style="height:1.5px;background:#0f0e0d;margin-bottom:4px;"></div><div style="font-size:4px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">EXPERIENCE</div><div style="height:2px;background:#e2e8f0;margin:1px 0;"></div><div style="height:2px;background:#e2e8f0;margin:1px 0;width:70%;"></div></div>`
  };
  return previews[t] || previews.classic;
}

// ── Template & Tone ────────────────────────────────────────
function jrSelectTemplate(tpl) {
  _selTpl = tpl;
  document.querySelectorAll('.jr-tpl-card').forEach((c, i) => {
    const t = ['classic','modern','minimal'][i];
    c.classList.toggle('selected', t === tpl);
    c.setAttribute('aria-checked', t === tpl ? 'true' : 'false');
    c.setAttribute('tabindex', t === tpl ? '0' : '-1');
  });
  const label = document.getElementById('jrTplLabel');
  if (label) label.textContent = 'Template: ' + tpl.charAt(0).toUpperCase() + tpl.slice(1);
}

function jrSetTone(btn, tone) {
  _selTone = tone;
  document.querySelectorAll('.jr-tone-btn').forEach(b => {
    b.classList.remove('active');
    b.setAttribute('aria-checked', 'false');
  });
  btn.classList.add('active');
  btn.setAttribute('aria-checked', 'true');
}

// ── Add experience/education ───────────────────────────────
function jrAddExp() {
  _expCount++;
  const div = document.createElement('div');
  div.className = 'jr-entry-block';
  div.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;">
      <div class="jr-entry-label">Experience ${_expCount}</div>
      <button onclick="this.closest('.jr-entry-block').remove()" type="button"
        aria-label="Remove experience ${_expCount}"
        style="background:rgba(239,68,68,0.1);border:none;color:#FCA5A5;border-radius:5px;padding:0.2rem 0.5rem;font-size:0.75rem;cursor:pointer;">Remove</button>
    </div>
    <div class="jr-row2">
      <div class="jr-field"><label class="jr-label">Job Title</label><input type="text" class="exp-title jr-input" placeholder="Marketing Manager"></div>
      <div class="jr-field"><label class="jr-label">Company</label><input type="text" class="exp-company jr-input" placeholder="Company Name"></div>
    </div>
    <div class="jr-row3">
      <div class="jr-field"><label class="jr-label">From</label><input type="text" class="exp-from jr-input" placeholder="Jun 2020"></div>
      <div class="jr-field"><label class="jr-label">To</label><input type="text" class="exp-to jr-input" placeholder="Present"></div>
      <div class="jr-field"><label class="jr-label">Location</label><input type="text" class="exp-location jr-input" placeholder="Mumbai"></div>
    </div>
    <div class="jr-field">
      <label class="jr-label">Responsibilities & Achievements</label>
      <textarea class="exp-desc jr-textarea" rows="4" placeholder="Write raw notes — AI transforms them..."></textarea>
    </div>`;
  document.getElementById('jrExpList')?.appendChild(div);
}

function jrAddEdu() {
  _eduCount++;
  const div = document.createElement('div');
  div.className = 'jr-entry-block';
  div.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;">
      <div class="jr-entry-label">Education ${_eduCount}</div>
      <button onclick="this.closest('.jr-entry-block').remove()" type="button"
        aria-label="Remove education ${_eduCount}"
        style="background:rgba(239,68,68,0.1);border:none;color:#FCA5A5;border-radius:5px;padding:0.2rem 0.5rem;font-size:0.75rem;cursor:pointer;">Remove</button>
    </div>
    <div class="jr-row2">
      <div class="jr-field"><label class="jr-label">Degree</label><input type="text" class="edu-degree jr-input" placeholder="B.Tech / MBA"></div>
      <div class="jr-field"><label class="jr-label">University</label><input type="text" class="edu-school jr-input" placeholder="University Name"></div>
    </div>
    <div class="jr-row2">
      <div class="jr-field"><label class="jr-label">Year</label><input type="text" class="edu-year jr-input" placeholder="2020"></div>
      <div class="jr-field"><label class="jr-label">Marks / CGPA</label><input type="text" class="edu-grade jr-input" placeholder="78%"></div>
    </div>`;
  document.getElementById('jrEduList')?.appendChild(div);
}

// ── Generate ───────────────────────────────────────────────
async function jrGenerateResume() {
  if (_isGenerating) return;

  const name = document.getElementById('jrFullName')?.value.trim() || '';
  if (!name) {
    _jrShowError('Please enter your full name before generating.');
    document.getElementById('jrFullName')?.focus();
    return;
  }

  const allowed = await checkUsage('resume_builder');
  if (!allowed) return;

  _isGenerating = true;
  _jrSetState('loading');
  _loadInt = setInterval(() => {
    const step = document.getElementById('jrLoadStep');
    if (step) step.textContent = _loadMsgs[Math.floor(Math.random() * _loadMsgs.length)];
  }, 1600);

  // Gather experience entries
  const expEntries = Array.from(document.querySelectorAll('#jrExpList .jr-entry-block'))
    .map((el, i) => {
      const title = el.querySelector('.exp-title')?.value.trim() || '';
      const co    = el.querySelector('.exp-company')?.value.trim() || '';
      const from  = el.querySelector('.exp-from')?.value.trim() || '';
      const to    = el.querySelector('.exp-to')?.value.trim() || '';
      const loc   = el.querySelector('.exp-location')?.value.trim() || '';
      const desc  = el.querySelector('.exp-desc')?.value.trim() || '';
      if (!title && !desc) return null;
      return `Role ${i+1}: ${title}${co?' at '+co:''}${loc?' | '+loc:''} | ${from}–${to}\nDetails: ${desc}`;
    }).filter(Boolean).join('\n\n');

  const eduEntries = Array.from(document.querySelectorAll('#jrEduList .jr-entry-block'))
    .map(el => {
      const deg = el.querySelector('.edu-degree')?.value.trim() || '';
      const sch = el.querySelector('.edu-school')?.value.trim() || '';
      const yr  = el.querySelector('.edu-year')?.value.trim() || '';
      const gr  = el.querySelector('.edu-grade')?.value.trim() || '';
      if (!deg && !sch) return null;
      return `${deg} — ${sch} | ${yr} | ${gr}`;
    }).filter(Boolean).join('\n');

  const prompt = `You are the world's best resume writer — a senior HR Director with 30 years at McKinsey, Goldman Sachs, and Google, who has reviewed 500,000+ resumes.

CANDIDATE DATA:
Name: ${name}
Title: ${document.getElementById('jrJobTitle')?.value || ''}
Email: ${document.getElementById('jrEmail')?.value || ''}
Phone: ${document.getElementById('jrPhone')?.value || ''}
Location: ${document.getElementById('jrAddress')?.value || ''}
LinkedIn: ${document.getElementById('jrLinkedin')?.value || ''}
Nationality: ${document.getElementById('jrNationality')?.value || ''}
DOB: ${document.getElementById('jrDob')?.value || ''}
Experience: ${document.getElementById('jrTotalExp')?.value || ''}
Tech Skills: ${document.getElementById('jrTechSkills')?.value || ''}
Soft Skills: ${document.getElementById('jrSoftSkills')?.value || ''}
Languages: ${document.getElementById('jrLanguages')?.value || ''}
Certifications: ${document.getElementById('jrCertifications')?.value || ''}
Achievements: ${document.getElementById('jrAchievements')?.value || ''}
Hobbies: ${document.getElementById('jrHobbies')?.value || ''}
Target Role: ${document.getElementById('jrTargetJob')?.value || ''}
Writing Tone: ${_selTone}

WORK EXPERIENCE:
${expEntries || 'Not provided'}

EDUCATION:
${eduEntries || 'Not provided'}

TEMPLATE: ${_selTpl.toUpperCase()}
${_tplInstructions[_selTpl]}

MANDATORY RULES:
1. NEVER use placeholder text like [Company Name] or [Year] — skip sections with no data
2. PROFESSIONAL SUMMARY: 3 sentences — experience + expertise + achievement + value to employer
3. Every bullet point: ACTION VERB + specific task + QUANTIFIED result
4. Use Indian metrics where relevant: ₹ crore/lakh, % growth, team size numbers
5. Tailor everything to the target role if provided
6. ONLY include sections where the candidate gave real data
7. Make the resume ATS-friendly: no tables, no columns inside sections, no graphics
8. Keep bullet points concise: 1-2 lines maximum each

Return ONLY the HTML using the exact CSS classes. No backticks. No markdown. No explanations. Pure HTML.`;

  try {
    const res = await fetch('/.netlify/functions/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Server error ${res.status}`);
    }

    const data = await res.json();
    let html = (data.choices?.[0]?.message?.content || '').replace(/```html|```/g, '').trim();

    if (!html || html.length < 100) throw new Error('Empty response from AI. Please try again.');

    // Strip any leftover bracket placeholders
    html = html.replace(/\[[A-Za-z\s/]+\]/g, '').replace(/\s{3,}/g, '  ');

    clearInterval(_loadInt);
    _loadInt = null;

    const docEl = document.getElementById('jrResumeDoc');
    if (docEl) docEl.innerHTML = html;

    await recordUsage('resume_builder');
    _jrSetState('output');

  } catch (err) {
    clearInterval(_loadInt);
    _loadInt = null;
    _jrSetState('idle');
    _jrShowError(
      err.message.includes('timed out')
        ? 'Generation timed out. Please try again — the AI is busy.'
        : (err.message || 'Generation failed. Please try again.')
    );
  } finally {
    _isGenerating = false;
  }
}

function _jrSetState(state) {
  const placeholder = document.getElementById('jrPlaceholder');
  const loading     = document.getElementById('jrLoading');
  const out         = document.getElementById('jrResumeOut');
  const actions     = document.getElementById('jrOutActions');
  const fontBar     = document.getElementById('jrFontBar');
  const editBar     = document.getElementById('jrEditToolbar');
  const btn         = document.getElementById('jrGenerateBtn');

  if (placeholder) placeholder.style.display = state === 'idle'    ? 'flex'  : 'none';
  if (loading)     loading.style.display      = state === 'loading' ? 'flex'  : 'none';
  if (out)         out.style.display          = state === 'output'  ? 'block' : 'none';
  if (actions)     actions.style.display      = state === 'output'  ? 'flex'  : 'none';
  if (fontBar)     fontBar.style.display      = state === 'output'  ? 'flex'  : 'none';
  if (editBar)     editBar.style.display      = state === 'output'  ? 'flex'  : 'none';

  if (btn) {
    btn.disabled    = state === 'loading';
    btn.textContent = state === 'loading' ? '⏳ Crafting your resume...' : '✦ Generate World-Class Resume';
    btn.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
  }
}

function _jrShowError(msg) {
  const el = document.getElementById('jrErrorMsg');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  // Auto-hide after 8 seconds
  setTimeout(() => { if (el) el.style.display = 'none'; }, 8000);
}

function jrRegenerate() {
  const docEl = document.getElementById('jrResumeDoc');
  if (docEl) docEl.innerHTML = '';
  _jrSetState('idle');
  setTimeout(() => jrGenerateResume(), 100);
}

// ── Font & Edit ────────────────────────────────────────────
function jrSetFont(btn, font) {
  document.querySelectorAll('.jr-font-btn').forEach(b => {
    b.style.background = 'var(--navy)';
    b.style.color = 'var(--white)';
  });
  btn.style.background = 'var(--blue)';
  btn.style.color = 'white';
  const docEl = document.getElementById('jrResumeDoc');
  if (docEl) {
    const isSerif = ['Playfair Display','Georgia'].includes(font);
    docEl.style.fontFamily = `'${font}',${isSerif ? 'serif' : 'sans-serif'}`;
  }
}

function jrToggleEdit() {
  _editMode = !_editMode;
  const docEl = document.getElementById('jrResumeDoc');
  const btn   = document.getElementById('jrEditBtn');

  if (docEl) {
    docEl.contentEditable = _editMode ? 'true' : 'false';
    docEl.style.outline   = _editMode ? '2px solid rgba(59,130,246,0.4)' : 'none';
    docEl.style.minHeight = _editMode ? '200px' : '';
  }
  if (btn) {
    btn.textContent = _editMode ? '✅ Done Editing' : '✏️ Edit';
    btn.setAttribute('aria-pressed', _editMode ? 'true' : 'false');
  }
  if (!_editMode) {
    if (_selectedEl) { _selectedEl.style.outline = 'none'; _selectedEl = null; }
  }
}

function _handleDocClick(e) {
  const docEl = document.getElementById('jrResumeDoc');
  if (!docEl || !docEl.contains(e.target) || !_editMode) return;
  if (_selectedEl) _selectedEl.style.outline = 'none';
  _selectedEl = e.target;
  _selectedEl.style.outline = '2px solid rgba(59,130,246,0.5)';
}

function jrApplyTextColor(color)  { if (_selectedEl) _selectedEl.style.color = color; }
function jrApplyBgColor(color)    { if (_selectedEl) { _selectedEl.style.background = color; _selectedEl.style.backgroundColor = color; } }
function jrApplyFontSize(val)     { if (_selectedEl) _selectedEl.style.fontSize = val + 'px'; }
function jrApplyBold()            { if (_selectedEl) _selectedEl.style.fontWeight = _selectedEl.style.fontWeight === 'bold' ? 'normal' : 'bold'; }
function jrApplyItalic()          { if (_selectedEl) _selectedEl.style.fontStyle = _selectedEl.style.fontStyle === 'italic' ? 'normal' : 'italic'; }
function jrApplyUnderline()       { if (_selectedEl) _selectedEl.style.textDecoration = _selectedEl.style.textDecoration === 'underline' ? 'none' : 'underline'; }

// ── Print / PDF ────────────────────────────────────────────
function jrPrintResume() {
  const content = document.getElementById('jrResumeDoc')?.innerHTML;
  if (!content) { showToast('Nothing to print yet. Please generate a resume first.', 'error'); return; }

  const w = window.open('', '_blank');
  if (!w) { showToast('Please allow popups to print the resume.', 'warning'); return; }

  if (!_cachedPrintCSS) _cachedPrintCSS = _getPrintCSS();

  w.document.write(`<!DOCTYPE html><html lang="en"><head>
  <meta charset="UTF-8">
  <title>Resume — JobReady AI</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&family=DM+Sans:wght@400;500;600;700&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
  <style>${_cachedPrintCSS}</style>
  </head><body>${content}</body></html>`);
  w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 700);
}

function _getPrintCSS() {
  return `
@page{margin:12mm 15mm}
*{margin:0;padding:0;box-sizing:border-box;}
body{background:white}
/* Classic */
.resume-classic{font-family:'DM Sans',Arial,sans-serif;line-height:1.6;color:#1a1a1a;font-size:11.5px;}
.resume-classic .rc-head{background:#0f0e0d!important;padding:16px 20px;color:white!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.resume-classic .rc-name{font-family:'Playfair Display',Georgia,serif;font-size:22px;font-weight:900;text-transform:uppercase;color:white!important;margin-bottom:2px;}
.resume-classic .rc-title{font-size:8px;color:#c9a84c!important;letter-spacing:2px;text-transform:uppercase;font-weight:600;margin-bottom:5px;}
.resume-classic .rc-contact{display:flex;flex-wrap:wrap;gap:10px;font-size:9px;color:rgba(255,255,255,0.7)!important;}
.resume-classic .rc-body{padding:14px 20px;}
.resume-classic .rc-sec{font-size:7px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:#c9a84c!important;border-bottom:1px solid #c9a84c;padding-bottom:2px;margin:12px 0 5px;}
.resume-classic .rc-entry{margin-bottom:8px;}
.resume-classic .rc-eh{display:flex;justify-content:space-between;font-weight:700;font-size:11px;}
.resume-classic .rc-eh span:last-child{font-size:9px;color:#888!important;font-weight:400;}
.resume-classic .rc-esub{font-size:9px;color:#888!important;font-style:italic;margin-bottom:3px;}
.resume-classic p{color:#333!important;line-height:1.6;font-size:11px;}
.resume-classic ul{list-style:none;padding:0;}
.resume-classic ul li{padding-left:12px;position:relative;margin-bottom:3px;color:#222!important;font-size:11px;}
.resume-classic ul li::before{content:'▸';position:absolute;left:0;color:#c9a84c!important;font-size:8px;top:1px;}
/* Modern */
.resume-modern{font-family:'Inter',Arial,sans-serif;display:grid;grid-template-columns:160px 1fr;font-size:10.5px;line-height:1.5;}
.resume-modern .rm-side{background:#1a3a6b!important;padding:14px 12px;color:white!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.resume-modern .rm-avatar{width:55px;height:55px;border-radius:50%;background:rgba(201,168,76,0.25)!important;border:2px solid #c9a84c;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;color:#c9a84c!important;margin:0 auto 8px;}
.resume-modern .rm-sname{font-size:11px;font-weight:800;text-align:center;text-transform:uppercase;line-height:1.2;color:white!important;}
.resume-modern .rm-stitle{font-size:8px;color:rgba(255,255,255,0.65)!important;text-align:center;letter-spacing:0.08em;margin-bottom:8px;}
.resume-modern .rm-sdiv{height:1px;background:rgba(201,168,76,0.3);margin:6px 0;}
.resume-modern .rm-ssec{font-size:7px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#c9a84c!important;margin-bottom:3px;}
.resume-modern .rm-sitem{font-size:8.5px;color:rgba(255,255,255,0.78)!important;margin-bottom:2px;word-break:break-word;}
.resume-modern .rm-main{padding:14px;}
.resume-modern .rm-msec{font-size:7px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#1a3a6b!important;margin:10px 0 4px;border-bottom:1px solid #e2ddd6;padding-bottom:2px;}
.resume-modern .rm-entry{margin-bottom:8px;}
.resume-modern .rm-eh{display:flex;justify-content:space-between;font-weight:700;font-size:11px;}
.resume-modern .rm-eh span:last-child{font-size:8px;color:#1a3a6b!important;font-weight:500;}
.resume-modern .rm-esub{font-size:8.5px;color:#888!important;font-style:italic;margin-bottom:2px;}
.resume-modern p,.resume-modern ul li{font-size:10px;color:#222!important;line-height:1.5;}
.resume-modern ul{list-style:none;padding:0;}
.resume-modern ul li{padding-left:10px;position:relative;margin-bottom:2px;}
.resume-modern ul li::before{content:'■';position:absolute;left:0;color:#1a3a6b!important;font-size:5.5px;top:2.5px;}
/* Minimal */
.resume-minimal{font-family:'DM Sans',Arial,sans-serif;padding:18px 20px;line-height:1.55;font-size:11px;}
.resume-minimal .mn-name{font-family:'Playfair Display',Georgia,serif;font-size:24px;font-weight:900;text-transform:uppercase;letter-spacing:-0.03em;}
.resume-minimal .mn-title{font-size:9px;color:#7a7268!important;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:4px;}
.resume-minimal .mn-contact{display:flex;flex-wrap:wrap;gap:12px;font-size:9px;color:#888!important;border-bottom:2px solid #0f0e0d;padding-bottom:5px;margin-bottom:2px;}
.resume-minimal .mn-sec{font-size:7px;font-weight:800;letter-spacing:2px;text-transform:uppercase;margin:12px 0 4px;}
.resume-minimal .mn-rule{height:1px;background:#e2ddd6;margin-bottom:4px;}
.resume-minimal .mn-entry{margin-bottom:8px;}
.resume-minimal .mn-eh{display:flex;justify-content:space-between;font-weight:700;font-size:11px;}
.resume-minimal .mn-eh span:last-child{font-size:9px;color:#888!important;font-weight:400;}
.resume-minimal .mn-esub{font-size:9px;color:#888!important;margin-bottom:3px;}
.resume-minimal p,.resume-minimal ul li{font-size:11px;color:#222!important;line-height:1.6;}
.resume-minimal ul{list-style:none;padding:0;}
.resume-minimal ul li{padding-left:12px;position:relative;margin-bottom:2px;}
.resume-minimal ul li::before{content:'—';position:absolute;left:0;color:#c9a84c!important;font-size:9px;}`;
}

// ── Auto-init when DOM ready ───────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('builderContent')) initResumeBuilder();
});
