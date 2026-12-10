// Real-browser test: loads the unpacked extension in Chromium and drives the controlled test site.
// Run locally:  npx playwright install chromium && npm run test:e2e
import { test, expect, chromium } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const EXT = path.resolve('extension');
let ctx;
test.beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-'));
  ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
});
test.afterAll(async () => { await ctx?.close(); });

const open = async f => { const p = await ctx.newPage(); await p.goto('/' + f); return p; };
const hostPresent = p => p.evaluate(() => !!document.getElementById('fg-host'));

test('legitimate newsletter: no warning, form submits to page handler', async () => {
  const p = await open('newsletter.html');
  await p.fill('#e', 'me@example.com'); await p.click('button[type=submit]');
  await expect(p.locator('#demo-result')).toBeVisible();
});
test('Aadhaar-on-newsletter: submission is paused and field highlighted', async () => {
  const p = await open('aadhaar-newsletter.html');
  await expect(p.locator('#a')).toHaveAttribute('data-fg-risk', /HIGH|CRITICAL|MEDIUM/);
  await p.fill('#e', 'me@example.com'); await p.click('button[type=submit]');
  await expect(p.locator('#demo-result')).toBeHidden();      // blocked until the user decides
  expect(await hostPresent(p)).toBe(true);
});
test('dynamic form is picked up after it is injected', async () => {
  const p = await open('dynamic.html');
  await expect(p.locator('#dyn')).toBeVisible({ timeout: 5000 });
  await p.click('#more');
  await expect(p.locator('input[name=aadhaar]')).toHaveAttribute('data-fg-risk', /.+/, { timeout: 5000 });
});
test('suspicious external destination is flagged before submit', async () => {
  const p = await open('external-submit.html');
  await p.click('button[type=submit]');
  await expect(p.locator('#demo-result')).toBeHidden();
  expect(await hostPresent(p)).toBe(true);
});
