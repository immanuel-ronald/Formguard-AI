/* FormGuard AI – DOM metadata extractor.
 * PRIVACY: reads structure only (labels, names, types, attributes). It never reads `.value` / `.checked` /
 * `.selectedIndex` of user-editable controls. For <input type=hidden> it reads the page-authored `value`
 * ATTRIBUTE solely to decide whether it is an off-site URL; the value itself is discarded. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FormGuardExtractor = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';
  const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const SKIP_TYPES = new Set(['submit', 'button', 'reset', 'image']);

  function hostOf(v) { try { return new URL(v, 'http://x.invalid/').hostname.replace(/^x\.invalid$/, ''); } catch (e) { return ''; } }
  function layoutAvailable(doc, win) { try { return win.innerWidth > 0 && doc.documentElement.getBoundingClientRect().width > 0; } catch (e) { return false; } }

  /** 'concealed' = still fillable by autofill but invisible; 'collapsed' = display:none / hidden attr (may be a later step); null = visible */
  function hiddenKind(el, win, layout) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (type === 'hidden') return 'type';
    if (type === 'file') return null; // custom-styled file pickers are common
    let collapsed = false, concealed = false;
    let n = el, depth = 0;
    while (n && n.nodeType === 1 && depth++ < 12) {
      let cs; try { cs = win.getComputedStyle(n); } catch (e) { break; }
      if (n.hidden || cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') collapsed = true;
      if (parseFloat(cs.opacity) === 0) concealed = true;
      const w = parseFloat(cs.width), h = parseFloat(cs.height);
      if (n === el || cs.overflow === 'hidden') { if ((!isNaN(w) && /px$/.test(cs.width) && w <= 2) || (!isNaN(h) && /px$/.test(cs.height) && h <= 2)) concealed = true; }
      if (cs.position === 'absolute' || cs.position === 'fixed') {
        const off = ['left', 'top', 'right', 'bottom'].some(k => { const v = parseFloat(cs[k]); return !isNaN(v) && /px$/.test(cs[k]) && v <= -500; });
        if (off) concealed = true;
      }
      if (/rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)/.test(cs.clip || '') || /inset\(\s*(50|100)%/.test(cs.clipPath || '')) concealed = true;
      if (parseFloat(cs.fontSize) === 0 && n === el) concealed = true;
      n = n.parentElement;
    }
    if (concealed) return 'concealed';
    if (collapsed) return 'collapsed';
    if (layout) { const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return 'collapsed'; }
    return null;
  }

  function textOf(node, max) { return node ? snippet(node, max || 120) : ''; }
  function labelFor(el, doc) {
    let t = '';
    const id = el.getAttribute('id');
    if (el.labels && el.labels.length) t = Array.from(el.labels).map(l => textOf(l, 120)).join(' ');
    else if (id) { const l = Array.from(doc.querySelectorAll('label[for]')).find(label => label.htmlFor === id); if (l) t = textOf(l, 120); }
    if (!t) { const l = el.closest && el.closest('label'); if (l) t = textOf(l, 120); }
    if (!t) t = clip(el.getAttribute('aria-label'), 120);
    if (!t) {
      const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      t = ids.map(i => { const n = doc.getElementById(i); return n ? textOf(n, 80) : ''; }).join(' ').trim();
    }
    if (!t) t = clip(el.getAttribute('title'), 120);
    if (el.type === 'hidden') return clip(t, 120);
    if (!t) t = clip(el.getAttribute('placeholder'), 80);
    if (!t) { const td = el.closest && el.closest('td'); const prev = td && td.previousElementSibling; if (prev) t = textOf(prev, 80); }
    if (!t) {
      const p = el.previousElementSibling; if (p && /^(LABEL|SPAN|DIV|B|STRONG|P)$/.test(p.tagName) && !p.children.length && !p.closest('[contenteditable], [role=textbox]') && textOf(p, 81).length < 80) t = textOf(p, 80);
    }
    return clip(t.replace(/[*:]+\s*$/, ''), 120);
  }

  function snippet(node, max) {
    const doc = node.ownerDocument; const out = [];
    const w = doc.createTreeWalker(node, 4 /* SHOW_TEXT */, null);
    let len = 0, n;
    while ((n = w.nextNode()) && len < max) {
      const p = n.parentElement; if (!p || p.closest('script,style,noscript,template,option,textarea,input,[contenteditable],[role=textbox]')) continue;
      const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t) { out.push(t); len += t.length + 1; }
    }
    return clip(out.join(' '), max);
  }
  function headingFor(form) {
    const lg = form.querySelector('legend'); if (lg) return textOf(lg, 120);
    const inner = form.querySelector('h1,h2,h3,h4'); if (inner) return textOf(inner, 120);
    let n = form, hops = 0;
    while (n && hops++ < 3) {
      let p = n.previousElementSibling, i = 0;
      while (p && i++ < 3) { if (/^H[1-4]$/.test(p.tagName)) return textOf(p, 120); const h = p.querySelector && p.querySelector('h1,h2,h3,h4'); if (h) return textOf(h, 120); p = p.previousElementSibling; }
      n = n.parentElement;
    }
    return '';
  }

  function extractControls(controls, doc, win, layout) {
    const fields = [], consents = [], elements = [], consentEls = [];
    const radioSeen = new Map();
    for (const el of controls) {
      const tag = el.tagName.toLowerCase();
      const type = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : el.getAttribute('role') || tag;
      if (SKIP_TYPES.has(type) || el.disabled) continue;
      if (type === 'checkbox') {
        const t = labelFor(el, doc) || textOf(el.parentElement, 300);
        const more = (el.closest('label') ? textOf(el.closest('label'), 300) : t);
        consents.push({ text: clip(more.length > t.length ? more : t, 300), preselected: !!el.defaultChecked, required: !!el.required, name: clip(el.getAttribute('name'), 60) });
        consentEls.push(el); continue;
      }
      if (type === 'radio') {
        const nm = el.getAttribute('name') || ('radio' + radioSeen.size);
        const opt = labelFor(el, doc);
        if (radioSeen.has(nm)) { const f = fields[radioSeen.get(nm)]; if (f.options.length < 120) f.options += ' ' + opt; continue; }
        const fs = el.closest('fieldset'); const lg = fs && fs.querySelector('legend');
        radioSeen.set(nm, fields.length);
        fields.push({ ref: fields.length, tag, type: 'radio-group', name: clip(nm, 80), id: clip(el.id, 60), label: lg ? textOf(lg, 100) : clip(nm, 60), placeholder: '', autocomplete: clip(el.getAttribute('autocomplete'), 60), required: !!el.required, options: opt, hidden: false, hiddenKind: null });
        elements.push(el); continue;
      }
      const hk = hiddenKind(el, win, layout);
      const f = {
        ref: fields.length, tag, type, name: clip(el.getAttribute('name'), 80), id: clip(el.getAttribute('id'), 60),
        label: labelFor(el, doc), placeholder: clip(el.getAttribute('placeholder'), 80), autocomplete: clip(el.getAttribute('autocomplete'), 60),
        required: !!el.required, hasPattern: !!el.getAttribute('pattern'), hidden: !!hk, hiddenKind: hk
      };
      if (tag === 'select') f.options = Array.from(el.options || []).slice(0, 6).map(o => clip(o.textContent, 30)).join(' ');
      if (type === 'hidden') { const raw = el.getAttribute('value') || ''; if (/^(https?:)?\/\//i.test(raw)) f.hiddenUrlHost = hostOf(raw); }
      fields.push(f); elements.push(el);
    }
    return { fields, consents, elements, consentEls };
  }

  function extractForm(form, index, doc, win, layout) {
    const custom = '[role=textbox],[role=combobox],[role=listbox],[contenteditable=true]';
    const controls = Array.from(form.elements).filter(e => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName));
    controls.push(...Array.from(form.querySelectorAll(custom)).filter(el => el.closest('form') === form && !el.matches('input,select,textarea') && !el.querySelector('input,select,textarea')));
    const c = extractControls(controls, doc, win, layout);
    const submits = Array.from(form.querySelectorAll('button:not([type=reset]), input[type=submit], input[type=image], [role=button]'));
    const alt = submits.map(b => b.getAttribute('formaction')).filter(Boolean).slice(0, 3);
    return {
      el: form, elements: c.elements, consentEls: c.consentEls,
      meta: {
        index, id: clip(form.getAttribute('id'), 60), name: clip(form.getAttribute('name'), 60),
        actionRaw: form.getAttribute('action'), altActions: alt, method: (form.getAttribute('method') || 'get').toLowerCase(),
        heading: headingFor(form), submitLabels: submits.map(b => clip(b.tagName === 'INPUT' ? b.getAttribute('value') : textOf(b, 40), 40)).filter(Boolean).slice(0, 4),
        textSnippet: snippet(form, 600), hasTextarea: !!form.querySelector('textarea'), fields: c.fields, consents: c.consents, orphan: false
      }
    };
  }

  function extractPage(doc, win) {
    win = win || doc.defaultView;
    const layout = layoutAvailable(doc, win);
    const loc = doc.location;
    const base = (() => { try { const u = new URL(doc.baseURI); return u.origin + u.pathname; } catch (e) { return loc.origin + loc.pathname; } })();
    const page = {
      url: loc.origin + loc.pathname, baseUrl: base, host: loc.hostname, protocol: loc.protocol, pathname: loc.pathname,
      title: clip(doc.title, 160), headings: Array.from(doc.querySelectorAll('h1,h2')).slice(0, 4).map(h => textOf(h, 120)).filter(Boolean),
      hasPrivacyLink: !!Array.from(doc.querySelectorAll('a')).slice(0, 400).find(a => /privacy|data protection|gdpr/i.test((a.textContent || '') + ' ' + (a.getAttribute('href') || '')))
    };
    const forms = [];
    Array.from(doc.forms).forEach(f => { const r = extractForm(f, forms.length, doc, win, layout); if (r.meta.fields.length || r.meta.consents.length) forms.push(r); });
    // inputs that live outside any <form> (typical for SPAs)
    const orphans = Array.from(doc.querySelectorAll('input, select, textarea, [role=textbox], [role=combobox], [role=listbox], [contenteditable=true]')).filter(e => !e.form && !e.closest('form') && !e.querySelector('input,select,textarea'));
    if (orphans.length) {
      const c = extractControls(orphans, doc, win, layout);
      if (c.fields.some(f => !f.hidden)) forms.push({ el: null, elements: c.elements, consentEls: c.consentEls, meta: { index: forms.length, id: '', name: '(inputs outside a <form>)', actionRaw: null, altActions: [], method: 'post', heading: '', submitLabels: [], textSnippet: snippet(doc.body, 600), hasTextarea: orphans.some(e => e.tagName === 'TEXTAREA'), fields: c.fields, consents: c.consents, orphan: true } });
    }
    return { page, forms };
  }
  return { extractPage, extractForm, hiddenKind };
});
