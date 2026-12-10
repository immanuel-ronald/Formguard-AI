/* FormGuard AI – content script.
 * Detects forms (incl. dynamic ones), analyses metadata locally, highlights risky fields, and intercepts
 * submissions of HIGH/CRITICAL forms with an explicit user choice. It NEVER reads entered values. */
(function () {
  'use strict';
  if (window.__formguardLoaded) return; window.__formguardLoaded = true;
  const E = self.FormGuardEngine, X = self.FormGuardExtractor, S = self.FormGuardSettings;
  const ORDER = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };
  const COLOR = { LOW: '#22c55e', MEDIUM: '#f59e0b', HIGH: '#ef4444', CRITICAL: '#ff3b5c' };

  let settings = S.sanitize();
  let records = [];                 // [{el, elements, consentEls, meta, rules, analysis, sig}]
  let page = null;
  const aiCache = new Map();        // signature -> {status, data}
  const approved = new WeakSet();   // forms the user explicitly allowed to submit
  let aiState = { status: 'off', note: '' };
  let timer = null, scanning = false, host = null, shadow = null, badge = null;

  // ------------------------------------------------------------------ helpers
  const sig = r => { const s = JSON.stringify([r.meta.fields.map(f => [f.type, f.name, f.label, f.hidden, f.hiddenKind]), r.meta.consents.map(c => [c.text, c.preselected]), r.meta.actionRaw, r.meta.method]); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return String(h >>> 0); };
  const sendBg = msg => new Promise(res => { try { chrome.runtime.sendMessage(msg, r => res(chrome.runtime.lastError ? null : r)); } catch (e) { res(null); } });
  const ours = n => n && (n === host || (n.id && n.id.indexOf('fg-') === 0));

  // -------------------------------------------------------------- core scan
  function extractAll() { const out = X.extractPage(document, window); page = out.page; return out.forms; }
  function build(raw) {
    return raw.map(r => {
      const rules = E.analyzeForm(r.meta, page); const s = sig(r);
      const cached = aiCache.get(s);
      const analysis = settings.aiEnabled && cached && cached.status === 'done' ? E.mergeAI(rules, cached.data) : rules;
      return { el: r.el, elements: r.elements, consentEls: r.consentEls, meta: r.meta, rules, analysis, sig: s };
    });
  }
  function scan() {
    if (scanning) return; scanning = true;
    try {
      if (!settings.enabled) { records = []; clearHighlights(); renderBadge(); publish(); return; }
      records = build(extractAll());
      applyHighlights(); renderBadge(); publish();
      if (settings.aiEnabled) requestAI();
    } catch (e) { /* never break the host page */ }
    finally { scanning = false; }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(scan, 600); }

  function state() {
    const analyses = records.map(r => r.analysis);
    return {
      url: page ? page.url : location.origin + location.pathname, host: location.hostname, title: page ? page.title : '', protocol: location.protocol, scannedAt: Date.now(),
      protection: settings.enabled, hasPrivacyLink: page ? page.hasPrivacyLink : false, ai: { enabled: settings.aiEnabled, status: aiState.status, note: aiState.note },
      page: E.analyzePage(analyses, page || {}), forms: analyses
    };
  }
  function publish() { sendBg({ type: 'FG_SCAN_RESULT', state: state() }); }

  // ------------------------------------------------------------- AI (optional)
  async function requestAI() {
    const pending = records.filter(r => { const c = aiCache.get(r.sig); return !c; });
    if (!pending.length) { updateAIStatus(); return; }
    aiState = { status: 'pending', note: 'Analysing with AI…' }; publish();
    for (const r of pending) {
      aiCache.set(r.sig, { status: 'loading' });
      const res = await sendBg({ type: 'FG_AI_ANALYZE', payload: E.buildAIPayload(r.rules, r.meta, page) });
      if (res && res.ok) aiCache.set(r.sig, { status: 'done', data: res.data });
      else aiCache.set(r.sig, { status: 'failed', reason: res ? res.reason : 'no_response' });
    }
    records = build(extractAllCached()); applyHighlights(); renderBadge(); updateAIStatus(); publish();
  }
  function extractAllCached() { return records.map(r => ({ el: r.el, elements: r.elements, consentEls: r.consentEls, meta: r.meta })); }
  function updateAIStatus() {
    const cs = records.map(r => aiCache.get(r.sig)).filter(Boolean);
    const failed = cs.find(c => c.status === 'failed');
    const done = cs.find(c => c.status === 'done');
    if (!settings.aiEnabled) aiState = { status: 'off', note: 'AI analysis is off — using the local rule engine.' };
    else if (done && !done.data.ai_available) aiState = { status: 'fallback', note: 'AI unavailable: the backend has no model configured. Showing rule-based analysis.' };
    else if (done) aiState = { status: 'ready', note: 'AI analysis active (' + (done.data.provider || 'llm') + ').' };
    else if (failed) aiState = { status: 'offline', note: ({ unreachable: 'Backend not reachable', permission_needed: 'Permission needed for backend URL (open Detailed Analysis → Settings)', bad_backend_url: 'Backend URL must be https (or loopback)', timeout: 'Backend timed out' })[failed.reason] ? ({ unreachable: 'Backend not reachable', permission_needed: 'Permission needed for backend URL (open Detailed Analysis → Settings)', bad_backend_url: 'Backend URL must be https (or loopback)', timeout: 'Backend timed out' })[failed.reason] + ' — using rule-based analysis.' : 'AI unavailable (' + failed.reason + ') — using rule-based analysis.' };
  }

  // ------------------------------------------------------------- highlighting
  function ensureStyle() {
    if (document.getElementById('fg-style')) return;
    const st = document.createElement('style'); st.id = 'fg-style';
    st.textContent = '[data-fg-risk]{outline:2px solid var(--fg,#f59e0b)!important;outline-offset:2px!important;border-radius:3px}[data-fg-risk=HIGH]{--fg:#ef4444}[data-fg-risk=CRITICAL]{--fg:#ff3b5c}[data-fg-risk=MEDIUM]{--fg:#f59e0b}[data-fg-pulse]{animation:fgpulse .9s ease-in-out 3}@keyframes fgpulse{50%{outline-offset:6px}}@media(prefers-reduced-motion:reduce){[data-fg-pulse]{animation:none}}';
    (document.head || document.documentElement).appendChild(st);
  }
  function clearHighlights() { document.querySelectorAll('[data-fg-risk]').forEach(e => e.removeAttribute('data-fg-risk')); }
  function applyHighlights() {
    clearHighlights(); ensureStyle();
    for (const r of records) r.analysis.fields.forEach((f, i) => {
      const el = r.elements[i]; if (!el || !f.suspicious || f.hiddenKind === 'type') return;
      if (f.hidden && f.hiddenKind !== 'concealed') return;
      el.setAttribute('data-fg-risk', f.level === 'LOW' ? 'MEDIUM' : f.level);
    });
  }

  // --------------------------------------------------------------- UI (shadow)
  const CSS = `
:host{all:initial}*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.badge{position:fixed;right:16px;bottom:16px;z-index:2147483646;display:flex;align-items:center;gap:8px;padding:7px 12px 7px 9px;border-radius:999px;background:#0c1428;color:#e6edf7;border:1px solid #223152;box-shadow:0 6px 24px rgba(0,0,0,.35);font-size:12.5px;cursor:pointer;transition:transform .15s}
.badge:hover{transform:translateY(-2px)}.badge:focus-visible{outline:2px solid #22d3ee;outline-offset:2px}.dot{width:10px;height:10px;border-radius:50%}
.ov{position:fixed;inset:0;z-index:2147483647;background:rgba(5,9,20,.72);display:flex;align-items:center;justify-content:center;padding:16px}
.dlg{width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;background:#0c1428;color:#e6edf7;border:1px solid #223152;border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.6);padding:22px}
.hd{display:flex;gap:12px;align-items:flex-start}.ic{flex:none;width:40px;height:40px;border-radius:10px;display:grid;place-items:center;background:#16213a}
h2{margin:0;font-size:18px}.sub{margin:2px 0 0;color:#8fa0bd;font-size:13px}
.lvl{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;font-size:11.5px;font-weight:700;color:#0a1020}
p.sum{margin:14px 0 4px;font-size:14px;line-height:1.5}
h3{font-size:12.5px;margin:16px 0 6px;color:#8fa0bd;font-weight:600}
ul{list-style:none;margin:0;padding:0}li{padding:9px 11px;border:1px solid #223152;border-radius:9px;margin-bottom:6px;background:#111a2e;font-size:13px;line-height:1.45}
li b{display:block;font-size:13px}li span{color:#9fb0cc}.pill{display:inline-block;font-size:11px;padding:0 7px;border-radius:999px;background:#16213a;color:#7dd3fc;margin-left:6px}
.dest{font-size:12.5px;color:#9fb0cc;margin-top:10px;word-break:break-all}
.priv{font-size:11.5px;color:#7385a3;margin-top:12px}
.row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:18px}
button{font:inherit;font-size:13.5px;padding:9px 15px;border-radius:8px;border:1px solid #2b3d66;background:#16213a;color:#e6edf7;cursor:pointer}
button:hover{background:#1b2a4a}button:focus-visible{outline:2px solid #22d3ee;outline-offset:2px}
.pri{background:#2f7bff;border-color:#2f7bff;color:#fff}.pri:hover{background:#4a8dff}.dng{background:transparent;border-color:#7a2434;color:#ff8da0}.dng:hover{background:#2a1020}
@media(prefers-reduced-motion:reduce){.badge{transition:none}}`;

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div'); host.id = 'fg-host'; host.style.cssText = 'all:initial';
    shadow = host.attachShadow({ mode: 'closed' });
    const st = document.createElement('style'); st.textContent = CSS; shadow.appendChild(st);
    (document.body || document.documentElement).appendChild(host);
  }
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v); }
    for (const c of kids.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c))); // textContent only – page text is untrusted
    return n;
  }
  function shield(color) { const ns = 'http://www.w3.org/2000/svg'; const s = document.createElementNS(ns, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '22'); s.setAttribute('height', '22'); const p = document.createElementNS(ns, 'path'); p.setAttribute('d', 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', color); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linejoin', 'round'); const c = document.createElementNS(ns, 'path'); c.setAttribute('d', 'M8.5 12.2l2.4 2.4 4.6-4.9'); c.setAttribute('fill', 'none'); c.setAttribute('stroke', color); c.setAttribute('stroke-width', '1.8'); c.setAttribute('stroke-linecap', 'round'); s.append(p, c); return s; }

  function renderBadge() {
    if (badge) { badge.remove(); badge = null; }
    if (!settings.enabled || !settings.showBadge || !records.length) return;
    ensureHost(); const p = E.analyzePage(records.map(r => r.analysis), page);
    badge = el('div', { class: 'badge', role: 'button', tabindex: '0', 'aria-label': `FormGuard AI: ${p.status}, risk ${p.score} of 100. Open detailed analysis.`, onclick: () => sendBg({ type: 'FG_OPEN_DETAILS' }), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sendBg({ type: 'FG_OPEN_DETAILS' }); } } },
      shield(COLOR[p.level]), el('span', {}, `${p.status} · ${p.score}`));
    shadow.appendChild(badge);
  }

  // ---------------------------------------------------- pre-submission warning
  let openDlg = null;
  function showWarning(rec, onProceed) {
    ensureHost(); closeDlg();
    const a = rec.analysis; const col = COLOR[a.level];
    const flagged = a.fields.map((f, i) => ({ f, i })).filter(x => x.f.suspicious || x.f.relevance === 'unexpected');
    const topF = a.findings.filter(f => f.severity !== 'info' && f.points >= 5).slice(0, 4);
    const previouslyFocused = document.activeElement;
    const close = () => { closeDlg(); if (previouslyFocused && previouslyFocused.focus) try { previouslyFocused.focus(); } catch (e) { } };
    const cancel = el('button', { class: 'pri', onclick: close }, 'Cancel submission');
    const review = el('button', { onclick: () => { close(); const t = flagged.length ? rec.elements[flagged[0].i] : null; if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.setAttribute('data-fg-pulse', ''); setTimeout(() => t.removeAttribute('data-fg-pulse'), 3000); try { t.focus({ preventScroll: true }); } catch (e) { } } } }, 'Review fields');
    const go = el('button', { class: 'dng', onclick: () => { closeDlg(); onProceed(); } }, 'Submit anyway');
    const dlg = el('div', { class: 'dlg', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'fg-t', 'aria-describedby': 'fg-d' },
      el('div', { class: 'hd' }, el('div', { class: 'ic' }, shield(col)), el('div', {}, el('h2', { id: 'fg-t' }, 'FormGuard AI paused this submission', el('span', { class: 'lvl', style: 'background:' + col }, `${a.level} · ${a.score}/100`)), el('p', { class: 'sub' }, `Form on ${location.hostname}`))),
      el('p', { class: 'sum', id: 'fg-d' }, a.summary),
      a.criticalFlags.length ? el('ul', {}, a.criticalFlags.map(c => el('li', { style: 'border-color:' + col }, el('b', {}, 'Security rule triggered'), el('span', {}, c.title)))) : null,
      topF.length ? el('h3', {}, 'Why this looks risky') : null,
      el('ul', {}, topF.map(f => el('li', {}, el('b', {}, f.title, f.source === 'ai' ? el('span', { class: 'pill' }, 'AI') : null), el('span', {}, f.detail)))),
      flagged.length ? el('h3', {}, 'Fields to review') : null,
      el('ul', {}, flagged.slice(0, 6).map(({ f }) => el('li', {}, el('b', {}, f.label || f.categoryLabel, el('span', { class: 'pill' }, f.hidden ? 'hidden' : f.categoryLabel)), el('span', {}, (f.aiReason || f.reasons[0] || 'Flagged by risk rules.'))))),
      el('p', { class: 'dest' }, 'Data would be sent to: ', a.destination.display || location.href, a.destination.flags.length ? ` (${a.destination.flags.join(', ')})` : ''),
      el('p', { class: 'priv' }, 'These are risk indicators, not proof the site is malicious. FormGuard never reads what you type.'),
      el('div', { class: 'row' }, go, review, cancel));
    const ov = el('div', { class: 'ov', onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } else if (e.key === 'Tab') { const b = [go, review, cancel]; const i = b.indexOf(shadow.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus(); } } }, dlg);
    shadow.appendChild(ov); openDlg = ov; cancel.focus();
  }
  function closeDlg() { if (openDlg) { openDlg.remove(); openDlg = null; } }

  function onSubmit(e) {
    try {
      if (!settings.enabled) return;
      const form = e.target; if (!(form instanceof HTMLFormElement)) return;
      if (approved.has(form)) { approved.delete(form); return; }
      const raw = extractAll().find(r => r.el === form); if (!raw) return;
      const rules = E.analyzeForm(raw.meta, page); const s = sig(raw); const c = aiCache.get(s);
      const analysis = settings.aiEnabled && c && c.status === 'done' ? E.mergeAI(rules, c.data) : rules;
      const rec = { el: form, elements: raw.elements, meta: raw.meta, analysis };
      const hit = ORDER[analysis.level] >= ORDER[settings.warnAt] || analysis.criticalFlags.length > 0;
      if (!hit) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const submitter = e.submitter || null;
      showWarning(rec, () => { approved.add(form); try { form.requestSubmit(submitter && submitter.form === form ? submitter : undefined); } catch (err) { try { form.requestSubmit(); } catch (e2) { form.submit(); } } });
    } catch (err) { /* fail open: never block the page because of an extension bug */ }
  }

  // -------------------------------------------------------------- lifecycle
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !msg) return false;
    if (msg.type === 'FG_RESCAN') { aiCache.clear(); scan(); respond({ ok: true }); }
    else if (msg.type === 'FG_GET_STATE') respond(state());
    return false;
  });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch[S.KEY]) return;
    const prev = settings; settings = S.sanitize(ch[S.KEY].newValue);
    if (prev.aiEnabled !== settings.aiEnabled) { aiCache.clear(); if (!settings.aiEnabled) aiState = { status: 'off', note: 'AI analysis is off — using the local rule engine.' }; }
    scan();
  });

  async function init() {
    settings = await S.get();
    document.addEventListener('submit', onSubmit, true);
    scan();
    const mo = new MutationObserver(muts => {
      if (muts.every(m => ours(m.target) || (m.target.id === 'fg-style') || [...m.addedNodes, ...m.removedNodes].every(n => ours(n)))) return;
      schedule();
    });
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'type', 'action', 'method', 'name', 'disabled'] });
    window.addEventListener('load', schedule, { once: true });
  }
  init();
})();
