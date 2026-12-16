import { it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { analyzeFile, E, X } from './helpers.js';

const S = createRequire(import.meta.url)('../../extension/lib/settings.js');
const google = 'https://docs.google.com/forms/d/fixture/viewform';
it('explains assignment evidence, compound fields and platform identity', () => {
  const { analyses: [a], summary } = analyzeFile('assignment.html', google);
  expect(a.platform).toBe('Google Forms');
  expect(a.purpose).toMatchObject({ id: 'assignment', confidence: 'high' });
  expect(a.fields[0].categories.sort()).toEqual(['academic_id', 'name']);
  expect(a.fields[0].relevance).toBe('expected');
  expect(a.fields.filter(f => f.hidden)).toHaveLength(9);
  expect(summary.hiddenFields).toBe(9);
  expect(a.fields.filter(f => f.hidden).every(f => f.label === '' && !!f.hiddenRole)).toBe(true);
  expect(analyzeFile('assignment.html', google.replace('google.com', 'google.com.example')).analyses[0].platform).toBeNull();
});
it('excludes editable text and redacts identifiers from outbound labels and headings', () => {
  const { dom } = analyzeFile('assignment.html', google);
  const doc = dom.window.document;
  doc.querySelector('[contenteditable]').textContent = 'PRIVATE ESSAY';
  doc.querySelector('h1').textContent += ' student@example.com';
  doc.querySelector('label').textContent += ' 1234 5678 9012';
  const { forms: [r], page } = X.extractPage(doc, dom.window);
  const payload = E.buildAIPayload(E.analyzeForm(r.meta, page), r.meta, page);
  expect(JSON.stringify(payload)).not.toMatch(/PRIVATE ESSAY|student@example|1234 5678/);
  expect(JSON.stringify(payload)).toContain('[redacted]');
});
it('persists settings and migrates old local endpoints', async () => {
  let stored = {};
  vi.stubGlobal('chrome', { storage: { local: { get: async () => stored, set: async changes => Object.assign(stored, changes) } } });
  try {
    await S.set({ backendUrl: 'http://127.0.0.1:8000/analyze/', warnAt: 'MEDIUM' });
    expect(await S.get()).toMatchObject({ backendUrl: S.DEFAULTS.backendUrl, warnAt: 'MEDIUM', aiEnabled: false });
    expect(S.sanitize({ backendUrl: 'https://service.example/api/analyze' }).backendUrl).toBe('https://service.example/api');
  } finally { vi.unstubAllGlobals(); }
});
