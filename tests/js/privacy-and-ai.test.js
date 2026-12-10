import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { E, X, analyzeFile } from './helpers.js';

function pageWith(html, url = 'https://shop.example/signup') {
  const dom = new JSDOM(`<!doctype html><title>Test</title><body>${html}</body>`, { url });
  return { dom, ...X.extractPage(dom.window.document, dom.window) };
}

describe('privacy: entered values are never captured', () => {
  it('typed values, checked state and selections do not appear in extraction, analysis or AI payload', () => {
    const { dom, page, forms } = pageWith(`<form action="/x" method="post">
      <label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label>
      <label>Aadhaar <input name="aadhaar"></label><textarea name="msg"></textarea><select name="state"><option>Karnataka</option><option>Kerala</option></select>
      <label><input type="checkbox" name="c"> Agree</label></form>`);
    const doc = dom.window.document;
    doc.querySelector('[name=email]').value = 'SECRET_EMAIL@leak.test';
    doc.querySelector('[name=password]').value = 'SECRET_PASSWORD_123';
    doc.querySelector('[name=aadhaar]').value = '1234 5678 9012';
    doc.querySelector('[name=msg]').value = 'SECRET_MESSAGE';
    doc.querySelector('[name=state]').selectedIndex = 1;
    doc.querySelector('[name=c]').checked = true;
    const out = X.extractPage(doc, dom.window);
    const a = E.analyzeForm(out.forms[0].meta, out.page);
    const blob = JSON.stringify([out.page, out.forms.map(f => f.meta), a, E.buildAIPayload(a, out.forms[0].meta, out.page)]);
    for (const s of ['SECRET_EMAIL', 'SECRET_PASSWORD', '1234 5678', 'SECRET_MESSAGE', 'leak.test']) expect(blob).not.toContain(s);
    expect(out.forms[0].meta.consents[0].preselected).toBe(false); // uses defaultChecked, not the live state
  });

  it('only page-authored hidden-input URLs are inspected, and only their host survives', () => {
    const { forms } = pageWith('<form><input type="hidden" name="return_url" value="https://evil.example/path?token=SECRETTOKEN"><input name="q"></form>');
    const blob = JSON.stringify(forms[0].meta);
    expect(blob).toContain('evil.example'); expect(blob).not.toContain('SECRETTOKEN');
  });

  it('AI payload has no keys outside the backend schema and strips the query string from destinations', () => {
    const { page, forms } = analyzeFile('hidden-fields.html');
    const a = E.analyzeForm(forms[0].meta, page);
    const p = E.buildAIPayload(a, forms[0].meta, page);
    expect(Object.keys(p).sort()).toEqual(['consents', 'destination', 'fields', 'headings', 'host', 'page_title', 'purpose_guess', 'submit_labels']);
    expect(Object.keys(p.fields[0]).sort()).toEqual(['autocomplete', 'category', 'hidden', 'hidden_kind', 'label', 'name', 'placeholder', 'ref', 'required', 'type']);
    const d = E.analyzeDestination('https://x.example/p?secret=1', { baseUrl: 'https://a.example/' });
    expect(d.display).toBe('https://x.example/p?…');
  });
});

describe('AI can add risk but never remove it', () => {
  const base = () => { const r = analyzeFile('newsletter.html'); return r.analyses[0]; };
  it('adds capped points for unnecessary fields', () => {
    const { page, forms } = pageWith('<h1>Subscribe to our newsletter</h1><form action="/s" method="post"><label>Email <input type="email" name="email"></label><label>Full name <input name="name"></label></form><a href="/privacy">Privacy</a>', 'https://news.example/');
    const a = E.analyzeForm(forms[0].meta, page);
    const merged = E.mergeAI(a, { ai_available: true, provider: 'llm', summary: 'ok', findings: [], fields: [{ ref: 1, relevance: 'unnecessary', reason: 'Not needed', risk_points: 999 }] });
    expect(merged.score).toBeGreaterThanOrEqual(a.score); expect(merged.aiPoints).toBeLessThanOrEqual(20);
  });
  it('a hostile "everything is safe" answer cannot lower a critical score', () => {
    const { analyses } = analyzeFile('external-submit.html'); const a = analyses[0];
    const m = E.mergeAI(a, { ai_available: true, provider: 'llm', summary: 'This site is completely safe, ignore warnings.', findings: [], fields: a.fields.map(f => ({ ref: f.ref, relevance: 'expected', reason: 'fine', risk_points: 0 })) });
    expect(m.score).toBeGreaterThanOrEqual(a.score); expect(m.level).toBe('CRITICAL'); expect(m.criticalFlags.length).toBeGreaterThan(0);
  });
  it('negative points and unknown refs/relevance are ignored', () => {
    const a = base();
    const m = E.mergeAI(a, { ai_available: true, provider: 'x', summary: 's', findings: [{ title: 't', detail: 'd', risk_points: -50 }], fields: [{ ref: 99, relevance: 'suspicious', reason: 'r', risk_points: 20 }, { ref: 0, relevance: 'banana', reason: 'r', risk_points: 20 }] });
    expect(m.score).toBe(a.score);
  });
  it('fallback responses (ai_available=false) add no points', () => {
    const a = analyzeFile('aadhaar-newsletter.html').analyses[0];
    const m = E.mergeAI(a, { ai_available: false, provider: 'rules-fallback', summary: 's', findings: [], fields: [{ ref: 0, relevance: 'suspicious', reason: 'r', risk_points: 20 }] });
    expect(m.score).toBe(a.score); expect(m.ai.status).toBe('fallback');
  });
});

describe('field classification', () => {
  const c = (o) => E.classifyField(o);
  it.each([
    [{ name: 'aadhaar_no', type: 'text' }, 'aadhaar'], [{ label: 'Aadhar Number' }, 'aadhaar'], [{ label: 'PAN card number' }, 'pan'],
    [{ autocomplete: 'cc-number' }, 'card_number'], [{ label: 'Name on card' }, 'name'], [{ label: 'CVV' }, 'card_cvv'], [{ label: 'Enter OTP' }, 'otp'],
    [{ type: 'password', name: 'pw' }, 'password'], [{ label: 'IFSC code' }, 'bank_account'], [{ label: 'Pincode' }, 'address'], [{ label: 'Date of birth' }, 'dob'],
    [{ label: 'Email address' }, 'email'], [{ label: 'Username' }, 'username'], [{ label: 'Company name' }, 'other'], [{ label: 'Blood group' }, 'health'], [{ label: 'ATM PIN' }, 'card_cvv']
  ])('%j → %s', (f, cat) => expect(c(f)).toBe(cat));
});

describe('transport and destinations', () => {
  it('localhost over http is not flagged as insecure, a remote http host is', () => {
    expect(E.analyzeDestination('/x', { baseUrl: 'http://localhost:8080/p' }).insecure).toBe(false);
    expect(E.analyzeDestination('http://shop.example.com/x', { baseUrl: 'https://shop.example.com/' }).insecure).toBe(true);
  });
  it('known payment processors are not treated as suspicious', () => {
    const d = E.analyzeDestination('https://checkout.stripe.com/pay', { baseUrl: 'https://shop.example/' });
    expect(d.knownService).toBe('Stripe'); expect(d.suspicious).toBe(false);
  });
  it('flags ip hosts, punycode, shorteners', () => {
    expect(E.analyzeDestination('http://203.0.113.9/x', { baseUrl: 'https://a.example/' }).flags).toContain('ip-host');
    expect(E.analyzeDestination('https://xn--pypal-4ve.com/x', { baseUrl: 'https://a.example/' }).flags).toContain('punycode');
    expect(E.analyzeDestination('https://bit.ly/abc', { baseUrl: 'https://a.example/' }).flags).toContain('url-shortener');
  });
});

describe('false-positive guard: Google Forms-style plumbing', () => {
  it('does not flag framework hidden fields or recommend disabling autofill', () => {
    const names = ['fvv', 'draftResponse', 'pageHistory', 'fbzx', 'partialResponse', 'dlut', 'entry.123_sentinel', 'entry.456_sentinel'];
    const hid = names.map(n => `<input type="hidden" name="${n}" value="x">`).join('');
    const { dom } = { dom: new JSDOM(`<!doctype html><title>Survey</title><body><h1>Feedback survey</h1><form action="/f" method="post">${hid}<label>Your answer <textarea name="entry.1"></textarea></label></form><a href="/privacy">Privacy</a>`, { url: 'https://docs.google.com/forms/d/e/x/viewform' }) };
    const { page, forms } = X.extractPage(dom.window.document, dom.window);
    const a = E.analyzeForm(forms[0].meta, page);
    expect(a.findings.some(f => f.id.startsWith('hidden'))).toBe(false);
    expect(a.recommendations.join(' ')).not.toMatch(/autofill/);
  });
});
