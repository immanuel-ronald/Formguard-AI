// Real-browser test: loads the unpacked extension in Chromium and drives the controlled test site.
// Run locally:  npx playwright install chromium && npm run test:e2e
import { test, expect, chromium } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const EXT = path.resolve('extension');
let ctx;
test.beforeAll(async ({}, testInfo) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-'));
  ctx = await chromium.launchPersistentContext(dir, { baseURL: testInfo.project.use.baseURL, channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
});
test.afterAll(async () => { await ctx?.close(); });

const open = async f => { const p = await ctx.newPage(); await p.goto('/' + f); return p; };
const hostPresent = p => p.evaluate(() => !!document.getElementById('fg-host'));

test('legitimate newsletter: no warning, form submits to page handler', async () => {
  const p = await open('newsletter.html');
  await p.fill('#e', 'me@example.com'); await p.click('button[type=submit]');
  await expect(p.locator('#demo-result')).toBeVisible();
});
for (const [choice, tabs] of [['Cancel submission', 0], ['Review fields', 2], ['Submit anyway', 1]]) {
  test('warning decision: ' + choice, async () => {
    const p = await open('aadhaar-newsletter.html');
    await expect(p.locator('#a')).toHaveAttribute('data-fg-risk', /.+/);
    let requests = 0;
    await p.route('**/subscribe', route => { requests++; return route.abort(); });
    await p.evaluate(() => {
      window.submissions = 0;
      document.addEventListener('submit', () => window.submissions++);
    });
    await p.getByRole('button', { name: 'Subscribe' }).click();
    // The warning uses a closed shadow root. Read its accessible controls through Chromium.
    const client = await ctx.newCDPSession(p);
    const focusedButton = async () => {
      const { nodes } = await client.send('Accessibility.getFullAXTree');
      return nodes.find(n => n.role?.value === 'button' &&
        n.properties?.some(prop => prop.name === 'focused' && prop.value.value))?.name?.value;
    };
    await expect.poll(focusedButton).toBe('Cancel submission');
    for (let i = 0; i < tabs; i++) await p.keyboard.press('Tab');
    await expect.poll(focusedButton).toBe(choice);
    await p.keyboard.press('Enter');
    if (choice === 'Review fields') await expect(p.locator('#a')).toBeFocused();
    if (choice === 'Submit anyway') await expect(p.locator('#demo-result')).toBeVisible();
    else await expect(p.getByRole('button', { name: 'Subscribe' })).toBeEnabled();
    await expect.poll(focusedButton).not.toBe(choice);
    expect(await p.evaluate(() => window.submissions)).toBe(choice === 'Submit anyway' ? 1 : 0);
    expect(requests).toBe(0);
    await p.close();
  });
}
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

test('dashboard tests the running backend and reports the same analysis outcome as the scan', async () => {
  test.skip(!process.env.FORMGUARD_BROWSER_INTEGRATION, 'Requires a running FormGuard backend on the development port.');
  const page = await open('assignment.html');
  const worker = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  for (const other of ctx.pages()) if (other !== page) await other.close();
  await page.bringToFront();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  const dashboard = await ctx.newPage();
  await dashboard.goto(new URL('/details.html?tabId=' + tabId, worker.url()).href);
  await dashboard.getByRole('button', { name: 'Test connection' }).click();
  await expect(dashboard.getByRole('button', { name: 'Test connection' }).locator('+ p')).toContainText(/Connected|Not configured/);
  await dashboard.getByRole('switch', { name: 'AI contextual analysis' }).check();
  const overview = dashboard.locator('#overview dd').last();
  await expect(overview).toHaveText(/Analysis completed|Local analysis remains active/);
  const scan = await worker.evaluate(async id => (await chrome.storage.session.get('tab:' + id))['tab:' + id], tabId);
  expect(await overview.textContent()).toBe(scan.ai.note);
  if (scan.ai.status !== 'ready') await expect(dashboard.locator('#forms')).toContainText(scan.ai.note);
  await dashboard.getByRole('switch', { name: 'AI contextual analysis' }).uncheck();
});
