/* FormGuard AI – service worker. Coordinates scans, badge, history, and (optional) AI backend calls.
 * The API key never lives here: the backend holds it. Only metadata (never entered values) is forwarded. */
importScripts('lib/settings.js');
const S = self.FormGuardSettings;
const COLORS = { LOW: '#22c55e', MEDIUM: '#f59e0b', HIGH: '#ef4444', CRITICAL: '#b91c1c', OFF: '#64748b' };
const MAX_PAYLOAD = 60000;

function fromOwnContext(sender) { return sender && sender.id === chrome.runtime.id; }

async function setBadge(tabId, state, settings) {
  try {
    if (!settings.enabled) { await chrome.action.setBadgeText({ tabId, text: 'OFF' }); await chrome.action.setBadgeBackgroundColor({ tabId, color: COLORS.OFF }); return; }
    if (!state || !state.page || !state.page.forms) { await chrome.action.setBadgeText({ tabId, text: '' }); return; }
    await chrome.action.setBadgeText({ tabId, text: String(state.page.score) });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: COLORS[state.page.level] || COLORS.OFF });
  } catch (e) { /* tab closed */ }
}

async function recordHistory(state) {
  const settings = await S.get();
  if (!settings.historyEnabled || !state.page || !state.page.forms) return;
  const { fg_history = [] } = await chrome.storage.local.get('fg_history');
  const now = Date.now();
  const last = fg_history[0];
  if (last && last.host === state.host && now - last.ts < 10 * 60 * 1000) { last.score = Math.max(last.score, state.page.score); last.level = state.page.level; last.forms = state.page.forms; last.ts = now; }
  else fg_history.unshift({ host: state.host, ts: now, score: state.page.score, level: state.page.level, forms: state.page.forms }); // hostname only: no paths, no values
  await chrome.storage.local.set({ fg_history: fg_history.slice(0, 100) });
}

async function callBackend(payload) {
  const s = await S.get();
  if (!s.aiEnabled) return { ok: false, reason: 'disabled' };
  if (!S.backendAllowed(s.backendUrl)) return { ok: false, reason: 'bad_backend_url' };
  const origin = new URL(s.backendUrl).origin + '/*';
  if (!(await chrome.permissions.contains({ origins: [origin] }))) return { ok: false, reason: 'permission_needed' };
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (s.apiToken) headers['X-FormGuard-Token'] = s.apiToken;
    const res = await fetch(s.backendUrl + '/analyze', { method: 'POST', headers, body: JSON.stringify({ form: payload }), signal: ctl.signal, credentials: 'omit' });
    if (!res.ok) return { ok: false, reason: 'http_' + res.status };
    const d = await res.json();
    if (typeof d !== 'object' || d === null || typeof d.summary !== 'string') return { ok: false, reason: 'bad_response' };
    return { ok: true, data: d };
  } catch (e) { return { ok: false, reason: e.name === 'AbortError' ? 'timeout' : 'unreachable' }; }
  finally { clearTimeout(t); }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!fromOwnContext(sender) || !msg || typeof msg.type !== 'string') return false;
  (async () => {
    try {
      if (msg.type === 'FG_SCAN_RESULT' && sender.tab) {
        const s = await S.get();
        const state = msg.state;
        await chrome.storage.session.set({ ['tab:' + sender.tab.id]: state });
        await setBadge(sender.tab.id, state, s);
        await recordHistory(state);
        sendResponse({ ok: true });
      } else if (msg.type === 'FG_AI_ANALYZE') {
        if (JSON.stringify(msg.payload || {}).length > MAX_PAYLOAD) return sendResponse({ ok: false, reason: 'too_large' });
        sendResponse(await callBackend(msg.payload));
      } else if (msg.type === 'FG_OPEN_DETAILS' && sender.tab) {
        await chrome.tabs.create({ url: chrome.runtime.getURL('details.html?tabId=' + sender.tab.id) });
        sendResponse({ ok: true });
      } else sendResponse({ ok: false, reason: 'unknown_type' });
    } catch (e) { sendResponse({ ok: false, reason: 'error' }); }
  })();
  return true;
});

chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove('tab:' + id));
chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'loading') chrome.storage.session.remove('tab:' + id); });
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && ch[S.KEY]) chrome.tabs.query({}).then(tabs => tabs.forEach(async t => { const st = (await chrome.storage.session.get('tab:' + t.id))['tab:' + t.id]; setBadge(t.id, st, S.sanitize(ch[S.KEY].newValue)); }));
});
chrome.runtime.onInstalled.addListener(() => { chrome.storage.session.setAccessLevel && chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }); });
