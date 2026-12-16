(async function () {
  'use strict';
  const { h, logo, gauge, COLORS } = window.FG; const S = window.FormGuardSettings;
  const main = document.getElementById('main');
  const tabId = Number(new URLSearchParams(location.search).get('tabId')) || null;
  document.getElementById('brand').replaceChildren(logo(26), 'FormGuard AI · Detailed analysis');
  const sevColor = s => COLORS[String(s).toUpperCase()] || '#475a80';
  const REL = { expected: ['Expected', 'LOW'], plausible: ['Optional', 'MEDIUM'], unverified: ['Unverified', 'MEDIUM'], unexpected: ['Unexpected', 'HIGH'], 'n/a': ['—', ''] };

  const getState = async () => tabId ? (await chrome.storage.session.get('tab:' + tabId))['tab:' + tabId] : null;

  async function render() {
    const st = await getState(); const settings = await S.get();
    main.replaceChildren(overview(st), st && st.forms.length ? formsSection(st) : emptyForms(st), await settingsSection(settings, st), await historySection(settings));
  }

  function overview(st) {
    if (!st) return h('section', { id: 'overview' }, h('h2', {}, 'Overview'), h('div', { class: 'card empty' }, 'No scan data for this tab. Open a website, then use the badge or popup to open this page.'));
    const p = st.page;
    const all = [].concat(...st.forms.map(f => f.findings.filter(x => x.points > 0).map(x => ({ ...x, form: f.index + 1 })))).sort((a, b) => b.points - a.points).slice(0, 9);
    const max = Math.max(10, ...all.map(a => a.points));
    return h('section', { id: 'overview' }, h('h2', {}, '1 · Website and overall risk'),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card hero' }, p.forms ? gauge(p.score, p.level, 150) : null, h('div', {}, h('span', { class: 'chip ' + p.level }, p.forms ? p.level : 'NO FORMS'), h('h1', {}, p.status), h('div', { class: 'muted' }, p.disclaimer))),
        h('div', { class: 'card' }, h('dl', { class: 'kv' },
          h('dt', {}, 'Website'), h('dd', {}, st.host), h('dt', {}, 'Page'), h('dd', {}, st.url), h('dt', {}, 'Title'), h('dd', {}, st.title || '—'),
          h('dt', {}, 'Connection'), h('dd', {}, st.protocol === 'https:' ? '🔒 HTTPS' : '⚠ Not encrypted (' + st.protocol.replace(':', '').toUpperCase() + ')'),
          h('dt', {}, 'Forms detected'), h('dd', {}, p.forms), h('dt', {}, 'Fields'), h('dd', {}, `${p.fields} total · ${p.sensitiveFields} sensitive · ${p.suspiciousFields} suspicious · ${p.hiddenFields} hidden`),
          h('dt', {}, 'Privacy notice'), h('dd', {}, st.hasPrivacyLink ? 'Link found' : 'Not found'), h('dt', {}, 'Scanned'), h('dd', {}, new Date(st.scannedAt).toLocaleTimeString()),
          h('dt', {}, 'AI analysis'), h('dd', {}, st.ai.note || '—')))),
      all.length ? h('div', { class: 'card', style: 'margin-top:14px' }, h('h3', { style: 'margin-top:0' }, 'Why this score — points added by each finding'),
        all.map(f => h('div', { class: 'contrib' }, h('span', {}, f.title.length > 44 ? f.title.slice(0, 41) + '…' : f.title, f.source === 'ai' ? h('span', { class: 'chip ghost', style: 'margin-left:6px' }, 'AI') : null), h('div', { class: 'bar' }, h('b', { style: `width:${f.points / max * 100}%;background:${sevColor(f.severity)}` })), h('span', {}, '+' + f.points))),
        h('p', { class: 'note' }, 'Score = sum of points (max 100). Deterministic security rules can set a floor of 80 and AI can only add risk, never remove it.')) : null,
      h('div', { class: 'card', style: 'margin-top:14px' }, h('h3', { style: 'margin-top:0' }, 'Recommended actions'), h('ul', { class: 'list' }, p.recommendations.map(r => h('li', {}, r)))));
  }
  const emptyForms = () => h('section', { id: 'forms' }, h('h2', {}, '2 · Forms'), h('div', { class: 'card empty' }, 'No forms detected in the main page.'));

  function formsSection(st) {
    return h('section', { id: 'forms' }, h('h2', {}, '2 · Form analysis'), st.forms.map(a => formCard(a, st.ai)));
  }
  function formCard(a, service) {
    const d = a.destination;
    return h('div', { class: 'card form-card' },
      h('div', { class: 'form-head' }, h('h3', {}, `Form ${a.index + 1}${a.heading ? ' — ' + a.heading : ''}`), h('span', { class: 'chip ' + a.level }, `${a.level} · ${a.score}`), a.aiPoints ? h('span', { class: 'chip ghost' }, `+${a.aiPoints} from AI`) : null),
      a.criticalFlags.length ? h('div', { class: 'banner', role: 'alert' }, h('b', {}, 'Deterministic security rule triggered: '), a.criticalFlags.map(c => c.title).join(' · ')) : null,
      h('p', {}, a.summary),
      a.platform ? h('p', {}, 'Hosted on ' + a.platform + '. The form creator’s identity is unverified.') : null,
      h('div', { class: 'grid g2' },
        h('div', {}, h('h3', {}, 'Purpose'), h('dl', { class: 'kv' }, h('dt', {}, 'Looks like'), h('dd', {}, `${a.purpose.label} (${a.purpose.confidence} confidence)`), h('dt', {}, 'Evidence'), h('dd', {}, a.purpose.evidence.join(', ') || '—'), h('dt', {}, 'Method'), h('dd', {}, a.method.toUpperCase()), h('dt', {}, 'Buttons'), h('dd', {}, a.submitLabels.join(', ') || '—'))),
        h('div', {}, h('h3', {}, 'Submission destination'), h('dl', { class: 'kv' }, h('dt', {}, 'Sends to'), h('dd', {}, d.display || '(this page)'), h('dt', {}, 'Relationship'), h('dd', {}, ({ 'same-page': 'Same page', 'same-origin': 'Same origin', 'same-site': 'Same site', 'cross-site': 'Different site' })[d.kind] || d.kind), h('dt', {}, 'Encryption'), h('dd', {}, d.insecure ? '⚠ Plain HTTP' : d.scheme === 'https' ? '🔒 HTTPS' : d.scheme), h('dt', {}, 'Known service'), h('dd', {}, d.knownService || 'No'), h('dt', {}, 'Warning signs'), h('dd', {}, d.flags.length ? d.flags.join(', ') : 'None')))),
      h('h3', {}, `Detected fields (${a.fields.length})`), fieldTable(a),
      hiddenBlock(a), consentBlock(a), aiBlock(a, service),
      h('h3', {}, 'Findings'), h('ul', { class: 'list' }, a.findings.filter(f => f.points > 0 && f.id !== 'routine').map(f => h('li', {}, h('b', {}, f.title, ' ', h('span', { class: 'chip ' + f.severity }, '+' + f.points), f.source === 'ai' ? h('span', { class: 'chip ghost', style: 'margin-left:6px' }, 'AI') : null), h('span', {}, f.detail)))),
      h('h3', {}, 'Recommended actions'), h('ul', { class: 'list' }, a.recommendations.map(r => h('li', {}, r))));
  }
  function fieldTable(a) {
    return h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['Field', 'Type of data', 'Sensitivity', 'Fit for purpose', 'Risk in context', 'Why'].map(x => h('th', {}, x)))),
      h('tbody', {}, a.fields.map(f => { const r = f.hidden ? ['Hidden', f.hiddenKind === 'concealed' ? 'HIGH' : 'MEDIUM'] : (REL[f.relevance] || REL['n/a']);
        return h('tr', { class: f.suspicious ? 'sus' : '' },
          h('td', {}, h('b', {}, f.label || f.name || '(unlabelled)'), h('span', { class: 'why' }, (f.type || '') + (f.name ? ' · ' + f.name : ''))),
          h('td', {}, f.categoryLabel), h('td', {}, h('div', { class: 'bar', style: 'width:70px' }, h('b', { style: `width:${f.sensitivity}%;background:#5b78b5` })), h('span', { class: 'note' }, f.sensitivity)),
          h('td', {}, f.hidden ? h('span', { class: 'chip ' + r[1] }, f.hiddenKind === 'type' ? 'Hidden input' : f.hiddenKind === 'concealed' ? 'Concealed' : 'Collapsed') : h('span', { class: 'chip ' + r[1] }, r[0])),
          h('td', {}, h('span', { class: 'chip ' + f.level }, f.risk)),
          h('td', {}, (f.reasons || []).slice(0, 2).join(' ') || '—', f.aiReason ? h('span', { class: 'why ai-note' }, 'AI: ' + f.aiReason) : null)); }))));
  }
  function hiddenBlock(a) {
    const hs = a.fields.filter(f => f.hidden);
    if (!hs.length) return null;
    return h('div', {}, h('h3', {}, `Hidden fields (${hs.length})`), h('ul', { class: 'list' }, hs.map(f => h('li', {}, h('b', {}, f.name || f.label || '(unnamed)', ' ', h('span', { class: 'chip ' + (f.hiddenKind === 'concealed' ? 'HIGH' : f.hiddenKind === 'collapsed' ? 'info' : 'MEDIUM') }, f.hiddenRole || f.hiddenKind)), h('span', {}, (f.reasons || []).join(' '))))));
  }
  function consentBlock(a) {
    if (!a.consents.length) return h('div', {}, h('h3', {}, 'Consent analysis'), h('p', { class: 'note' }, 'No consent checkboxes found.'));
    const FL = { 'preselected-marketing': 'Pre-ticked marketing', 'preselected-sharing': 'Pre-ticked data sharing', 'misleading-wording': 'Confusing wording', bundled: 'Bundled with terms', 'required-marketing': 'Marketing required' };
    return h('div', {}, h('h3', {}, `Consent analysis (${a.consents.length})`), h('ul', { class: 'list' }, a.consents.map(c => h('li', {}, h('b', {}, '“' + c.text + '”'), h('span', {}, `${c.kind} · ${c.preselected ? 'pre-ticked' : 'not pre-ticked'}${c.required ? ' · required' : ''} `), c.flags.map(f => h('span', { class: 'chip HIGH', style: 'margin-left:4px' }, FL[f] || f)), !c.flags.length ? h('span', { class: 'chip LOW', style: 'margin-left:4px' }, 'No issues') : null))));
  }
  function aiBlock(a, service) {
    const ai = a.ai;
    return h('div', {}, h('h3', {}, 'AI-generated explanation'),
      !ai || ai.status === 'fallback' ? h('p', { class: 'note' }, service.note || 'Disabled') :
      h('div', { class: 'card', style: 'background:var(--bg2)' }, h('p', { style: 'margin-top:0' }, ai.summary || '—'), (ai.notes || []).map(n => h('p', {}, h('b', {}, n.title + ': '), n.detail)), h('p', { class: 'note' }, `Provider: ${ai.provider}${ai.model ? ' · ' + ai.model : ''}. AI can raise a score but never lower it or override a security rule.`)));
  }

  async function settingsSection(s, st) {
    const saveErr = h('p', { class: 'note', role: 'status' });
    const url = h('input', { type: 'text', id: 'url', value: s.backendUrl, 'aria-label': 'Backend URL' });
    const tok = h('input', { type: 'password', id: 'tok', value: s.apiToken, autocomplete: 'off', 'aria-label': 'Backend access token' });
    const warn = h('select', { id: 'warn', onchange: e => S.set({ warnAt: e.target.value }), 'aria-label': 'Warn before submit at' }, ['MEDIUM', 'HIGH', 'CRITICAL'].map(v => h('option', { value: v, selected: v === s.warnAt }, v === 'HIGH' ? 'HIGH and above (recommended)' : v + ' and above')));
    const sw = (label, sub, key) => h('div', { class: 'row-sw' }, h('div', {}, h('b', {}, label), h('div', { class: 'note' }, sub)), h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: s[key], onchange: async e => { await S.set({ [key]: e.target.checked }); } }), h('i')));
    return h('section', { id: 'settings' }, h('h2', {}, '3 · Settings'), h('div', { class: 'card' },
      h('h3', {}, 'General settings'),
      sw('Protection', 'Scan forms and warn before risky submissions.', 'enabled'),
      sw('AI contextual analysis', 'Optional. Off by default.', 'aiEnabled'),
      h('div', { class: 'disc' }, h('b', {}, 'What leaves your browser if AI is on: '), 'only hostname, page title, headings, field labels/names/types, and consent wording — never anything you type, and never passwords or OTPs. The metadata goes to the backend URL below, which may forward it to an AI provider you configured. Nothing is sent when AI is off.'),
      h('div', { class: 'form-row' }, h('label', { for: 'warn' }, 'Warn before submit at'), warn),
      sw('Show page badge', 'Small shield in the corner of pages that contain forms.', 'showBadge'),
      sw('Keep scan history', 'Stores hostname, time and score locally. No page paths or form data.', 'historyEnabled'),
      h('h3', {}, 'AI service status'),
      !s.backendUrl ? h('p', {}, 'AI service deployment required for this build.') : null,
      h('p', { role: 'status' }, !s.aiEnabled ? 'Disabled' : st?.ai.note || 'Awaiting analysis.'),
      h('button', { class: 'btn', onclick: async e => {
        const output = e.currentTarget.nextElementSibling;
        output.textContent = 'Connecting';
        try { const result = await chrome.runtime.sendMessage({ type: 'FG_TEST_CONNECTION' }); output.textContent = S.serviceStatus(result.reason); }
        catch { output.textContent = S.serviceStatus('unreachable'); }
      } }, 'Test connection'), h('p', { role: 'status' }),
      h('details', {}, h('summary', {}, 'Advanced developer settings'),
      h('div', { class: 'form-row' }, h('label', { for: 'url' }, 'Backend URL'), url),
      h('div', { class: 'form-row' }, h('label', { for: 'tok' }, 'Access token (optional)'), tok),
      h('button', { class: 'btn', onclick: async () => {
        await S.set({ backendUrl: S.DEFAULTS.backendUrl, apiToken: '' }); render();
      } }, 'Restore default connection'),
      h('button', { class: 'btn primary', onclick: async () => {
        const u = url.value.trim().replace(/\/+$/, '');
        if (!S.backendAllowed(u)) { saveErr.textContent = 'Backend must use https (http is allowed only for localhost).'; return; }
        const origin = new URL(u).origin + '/*';
        let ok = true; try { ok = await chrome.permissions.contains({ origins: [origin] }) || await chrome.permissions.request({ origins: [origin] }); } catch (e) { ok = false; }
        if (!ok) { saveErr.textContent = 'Permission to contact that backend was not granted.'; return; }
        await S.set({ backendUrl: u, apiToken: tok.value, warnAt: warn.value }); saveErr.textContent = 'Saved.';
      } }, 'Save backend settings'), saveErr)));
  }
  async function historySection(s) {
    const { fg_history = [] } = await chrome.storage.local.get('fg_history');
    return h('section', { id: 'history' }, h('h2', {}, '4 · Scan history'), h('div', { class: 'card' },
      !s.historyEnabled ? h('p', { class: 'note' }, 'History is off. Turn on “Keep scan history” in Settings to record sites you scan (hostname, time and score only).') :
      !fg_history.length ? h('p', { class: 'note' }, 'No scans recorded yet.') :
      h('div', { class: 'tw' }, h('table', {}, h('thead', {}, h('tr', {}, ['Site', 'When', 'Forms', 'Risk'].map(x => h('th', {}, x)))), h('tbody', {}, fg_history.map(e => h('tr', {}, h('td', {}, e.host), h('td', {}, new Date(e.ts).toLocaleString()), h('td', {}, e.forms), h('td', {}, h('span', { class: 'chip ' + e.level }, e.score))))))),
      fg_history.length ? h('button', { class: 'btn sm', style: 'margin-top:12px', onclick: async () => { await chrome.storage.local.remove('fg_history'); render(); } }, 'Clear history') : null));
  }

  document.getElementById('rescan').addEventListener('click', async () => { try { await chrome.tabs.sendMessage(tabId, { type: 'FG_RESCAN' }); } catch (e) { } });
  chrome.storage.onChanged.addListener((ch, area) => { if ((area === 'session' && ch['tab:' + tabId]) ) render(); });
  render();
})();
