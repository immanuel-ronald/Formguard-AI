import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';

function boot(file, settings = {}) {
  const html = fs.readFileSync('testsite/' + file, 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost:8080/' + file, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window; const sent = [];
  w.chrome = {
    runtime: { id: 'x', lastError: null, sendMessage: (m, cb) => { sent.push(m); cb && cb({ ok: false }); }, onMessage: { addListener() {} } },
    storage: { local: { get: async () => ({ fg_settings: settings }) }, onChanged: { addListener() {} } }
  };
  for (const f of ['settings', 'engine', 'extractor']) w.eval(fs.readFileSync(`extension/lib/${f}.js`, 'utf8'));
  w.eval(fs.readFileSync('extension/content.js', 'utf8'));
  return { w, sent };
}
const tick = ms => new Promise(r => setTimeout(r, ms));

describe('content script', () => {
  it('blocks (preventDefault) a HIGH/CRITICAL form submit, shows a dialog host, and publishes a scan without values', async () => {
    const { w, sent } = boot('aadhaar-newsletter.html'); await tick(50);
    w.document.querySelector('[name=aadhaar_number]').value = 'TYPED_SECRET';
    const ev = new w.Event('submit', { cancelable: true, bubbles: true });
    w.document.querySelector('form').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(w.document.getElementById('fg-host')).toBeTruthy();
    const scan = sent.find(m => m.type === 'FG_SCAN_RESULT');
    expect(scan.state.page.level).toMatch(/HIGH|CRITICAL/);
    expect(JSON.stringify(sent)).not.toContain('TYPED_SECRET');
    expect(w.document.querySelector('[name=aadhaar_number]').getAttribute('data-fg-risk')).toBeTruthy();
  });
  it('does not interfere with a legitimate form', async () => {
    const { w, sent } = boot('newsletter.html'); await tick(50);
    const ev = new w.Event('submit', { cancelable: true, bubbles: true });
    w.document.querySelector('form').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(sent.find(m => m.type === 'FG_SCAN_RESULT').state.page.level).toBe('LOW');
  });
  it('does nothing when protection is off', async () => {
    const { w } = boot('aadhaar-newsletter.html', { enabled: false }); await tick(50);
    const ev = new w.Event('submit', { cancelable: true, bubbles: true });
    w.document.querySelector('form').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
  it('refreshes risk on attribute changes alone', async () => {
    const { w, sent } = boot('aadhaar-newsletter.html'); await tick(50);
    const field = w.document.querySelector('#a');
    expect(field.hasAttribute('data-fg-risk')).toBe(true);
    field.disabled = true;
    await tick(900);
    expect(field.hasAttribute('data-fg-risk')).toBe(false);
    expect(sent.at(-1).state.page.level).toBe('LOW');
    w.close();
  });
  it('reports embedded frames even when the main page has no forms', async () => {
    const { w, sent } = boot('newsletter.html'); await tick(50);
    w.document.querySelector('form').replaceWith(w.document.createElement('iframe'));
    await tick(900);
    expect(sent.at(-1).state.embeddedFrames).toBe(1);
    expect(sent.at(-1).state.page.forms).toBe(0);
    w.close();
  });
  it('detects dynamically inserted fields via MutationObserver', async () => {
    const { w, sent } = boot('newsletter.html'); await tick(50);
    const f = w.document.querySelector('form'); const i = w.document.createElement('input'); i.name = 'aadhaar'; i.type = 'text';
    const l = w.document.createElement('label'); l.textContent = 'Aadhaar number'; f.append(l, i);
    await tick(900);
    const last = sent.filter(m => m.type === 'FG_SCAN_RESULT').pop().state;
    expect(last.forms[0].fields.some(x => x.category === 'aadhaar')).toBe(true);
    expect(last.page.level).not.toBe('LOW');
  });
});
