/* Shared settings (content script, background, popup, details). Stored locally only – never synced. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FormGuardSettings = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';
  const KEY = 'fg_settings';
  const DEFAULTS = {
    enabled: true,            // protection on/off
    aiEnabled: false,         // external AI analysis is opt-in
    backendUrl: 'http://127.0.0.1:8000',
    apiToken: '',
    warnAt: 'HIGH',           // 'MEDIUM' | 'HIGH' | 'CRITICAL'
    showBadge: true,
    historyEnabled: false     // scan history only if explicitly enabled
  };
  function sanitize(s) {
    const o = Object.assign({}, DEFAULTS, s || {});
    o.enabled = !!o.enabled; o.aiEnabled = !!o.aiEnabled; o.showBadge = !!o.showBadge; o.historyEnabled = !!o.historyEnabled;
    if (!['MEDIUM', 'HIGH', 'CRITICAL'].includes(o.warnAt)) o.warnAt = 'HIGH';
    o.backendUrl = String(o.backendUrl || DEFAULTS.backendUrl).trim().replace(/\/+$/, '').slice(0, 300);
    o.apiToken = String(o.apiToken || '').slice(0, 200);
    return o;
  }
  async function get() { const r = await chrome.storage.local.get(KEY); return sanitize(r[KEY]); }
  async function set(patch) { const cur = await get(); const next = sanitize(Object.assign(cur, patch)); await chrome.storage.local.set({ [KEY]: next }); return next; }
  /** Backend must be https, or http only for loopback. */
  function backendAllowed(url) {
    try { const u = new URL(url); if (u.protocol === 'https:') return true; return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); } catch (e) { return false; }
  }
  return { KEY, DEFAULTS, sanitize, get, set, backendAllowed };
});
