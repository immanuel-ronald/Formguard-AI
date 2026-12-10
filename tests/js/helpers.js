import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export const E = require('../../extension/lib/engine.js');
export const X = require('../../extension/lib/extractor.js');

export function loadPage(file, url) {
  const html = fs.readFileSync(path.resolve('testsite', file), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  return new JSDOM(html, { url: url || 'http://localhost:8080/' + file });
}
export function analyzeFile(file, url) {
  const dom = loadPage(file, url);
  const { page, forms } = X.extractPage(dom.window.document, dom.window);
  const analyses = forms.map(f => E.analyzeForm(f.meta, page));
  return { dom, page, forms, analyses, summary: E.analyzePage(analyses, page) };
}
