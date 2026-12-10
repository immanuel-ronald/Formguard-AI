import { describe, it, expect } from 'vitest';
import { analyzeFile } from './helpers.js';

const top = r => r.analyses.slice().sort((a, b) => b.score - a.score)[0];

describe('legitimate forms are not over-flagged', () => {
  it('1 login → LOW', () => { const a = top(analyzeFile('login.html')); expect(a.purpose.id).toBe('login'); expect(a.level).toBe('LOW'); expect(a.criticalFlags).toHaveLength(0); });
  it('2 newsletter → LOW', () => { const a = top(analyzeFile('newsletter.html')); expect(a.purpose.id).toBe('newsletter'); expect(a.level).toBe('LOW'); });
  it('3 checkout with card → not HIGH', () => { const a = top(analyzeFile('checkout.html')); expect(a.purpose.id).toBe('checkout'); expect(['LOW', 'MEDIUM']).toContain(a.level); expect(a.score).toBeLessThan(60); });
  it('4 government form with Aadhaar/PAN → not HIGH', () => { const a = top(analyzeFile('gov-registration.html')); expect(a.purpose.id).toBe('government'); expect(a.score).toBeLessThan(60); });
});

describe('suspicious forms are flagged', () => {
  it('5 newsletter asking Aadhaar → HIGH+ and Aadhaar field flagged', () => {
    const a = top(analyzeFile('aadhaar-newsletter.html'));
    expect(a.purpose.id).toBe('newsletter');
    expect(a.score).toBeGreaterThanOrEqual(60);
    const f = a.fields.find(x => x.category === 'aadhaar');
    expect(f.relevance).toBe('unexpected'); expect(f.suspicious).toBe(true);
    expect(f.reasons.join(' ')).toMatch(/not normally needed/);
  });
  it('6 newsletter asking bank + PIN → CRITICAL', () => { const a = top(analyzeFile('bank-newsletter.html')); expect(a.level).toBe('CRITICAL'); });
  it('7 hidden fields → invisible inputs found, CSRF token ignored', () => {
    const a = top(analyzeFile('hidden-fields.html'));
    const conc = a.fields.filter(f => f.hiddenKind === 'concealed'); expect(conc.length).toBe(3);
    expect(a.findings.some(f => f.id === 'hidden')).toBe(true);
    const csrf = a.fields.find(f => f.name === 'csrf_token'); expect(csrf.points).toBe(0);
    expect(a.fields.find(f => f.name === 'return_url').reasons.join(' ')).toMatch(/another site/);
    expect(a.score).toBeGreaterThanOrEqual(30);
  });
  it('8 consent tricks → consent finding', () => {
    const a = top(analyzeFile('consent-tricks.html'));
    const f = a.findings.find(x => x.id === 'consent'); expect(f).toBeTruthy(); expect(f.points).toBeGreaterThanOrEqual(25);
    expect(a.consents.some(c => c.flags.includes('preselected-sharing'))).toBe(true);
    expect(a.consents.some(c => c.flags.includes('misleading-wording'))).toBe(true);
    expect(a.level === 'MEDIUM' || a.level === 'HIGH').toBe(true);
  });
  it('9 suspicious external destination → CRITICAL via deterministic rule', () => {
    const a = top(analyzeFile('external-submit.html'));
    expect(a.destination.suspicious).toBe(true); expect(a.destination.flags).toContain('suspicious-tld');
    expect(a.criticalFlags.map(c => c.id)).toContain('suspicious-destination'); expect(a.level).toBe('CRITICAL');
  });
  it('10 phishing look-alike → CRITICAL', () => {
    const a = top(analyzeFile('phishing.html'));
    expect(a.brand).toBe('HDFC Bank'); expect(a.criticalFlags.map(c => c.id)).toContain('phishing-pattern'); expect(a.level).toBe('CRITICAL');
  });
  it('12 password posted over http → CRITICAL', () => {
    const a = top(analyzeFile('insecure-http.html'));
    expect(a.destination.insecure).toBe(true); expect(a.criticalFlags.map(c => c.id)).toContain('insecure-credentials'); expect(a.level).toBe('CRITICAL');
  });
});

describe('explainability', () => {
  it('score equals the sum of listed finding points (capped at 100)', () => {
    for (const f of ['aadhaar-newsletter.html', 'hidden-fields.html', 'consent-tricks.html', 'checkout.html']) {
      const a = analyzeFile(f).analyses[0];
      const sum = Math.min(100, a.findings.reduce((s, x) => s + x.points, 0));
      expect(a.score).toBe(a.criticalFlags.length ? Math.max(sum, 80) : sum);
    }
  });
  it('page summary never claims certainty', () => { expect(analyzeFile('phishing.html').summary.disclaimer).toMatch(/not proof/); });
});
