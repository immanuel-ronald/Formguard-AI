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
    backendUrl: 'http://127.0.0.1:8765',
    apiToken: '',
    warnAt: 'HIGH',           // 'MEDIUM' | 'HIGH' | 'CRITICAL'
    showBadge: true,
    historyEnabled: false     // scan history only if explicitly enabled
  };
  function sanitize(s) {
    const o = Object.assign({}, DEFAULTS, s || {});
    o.enabled = !!o.enabled; o.aiEnabled = !!o.aiEnabled; o.showBadge = !!o.showBadge; o.historyEnabled = !!o.historyEnabled;
    if (!['MEDIUM', 'HIGH', 'CRITICAL'].includes(o.warnAt)) o.warnAt = 'HIGH';
    o.backendUrl = String(o.backendUrl || DEFAULTS.backendUrl).trim().replace(/\/+$/, '').replace(/\/(analyze|health)$/, '').slice(0, 300);
    if (['http://127.0.0.1:8000', 'http://localhost:8000'].includes(o.backendUrl) && !o.apiToken) o.backendUrl = DEFAULTS.backendUrl;
    o.apiToken = String(o.apiToken || '').slice(0, 200);
    return o;
  }
  async function get() { const r = await chrome.storage.local.get(KEY); return sanitize(r[KEY]); }
  async function set(patch) { const cur = await get(); const next = sanitize(Object.assign(cur, patch)); await chrome.storage.local.set({ [KEY]: next }); return next; }
  /** Backend must be https, or http only for loopback. */
  function backendAllowed(url) {
    try { const u = new URL(url); if (u.username || u.password || u.search || u.hash) return false; if (u.protocol === 'https:') return true; return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); } catch (e) { return false; }
  }
  function serviceStatus(reason) {
    const messages = {
      disabled: 'Disabled', pending: 'Connecting', connected: 'Connected', ready: 'Analysis completed',
      not_configured: 'Not configured. Configure the backend provider or deploy a service.',
      http_404: 'Connection failed. The FormGuard endpoint returned HTTP 404. Check the backend base URL.',
      http_401: 'Connection failed. The backend rejected the access token.',
      http_403: 'Connection failed. Access to the backend was denied.',
      provider_auth: 'Provider unavailable. Provider credentials were rejected.',
      provider_route_or_model: 'Provider unavailable. Check the provider endpoint and model (HTTP 404).',
      provider_quota: 'Rate limited. The AI provider account has exhausted its credits.',
      rate_limited: 'Rate limited', http_429: 'Rate limited', provider_timeout: 'Provider unavailable. Request timed out.',
      invalid_provider_response: 'Provider unavailable. Invalid analysis response.',
      provider_unavailable: 'Provider unavailable', timeout: 'Connection failed. Backend timed out.',
      permission_needed: 'Connection failed. Grant access in advanced settings.',
      wrong_service: 'Connection failed. This address serves a different application.',
      bad_response: 'Connection failed. Unexpected backend response.'
    };
    return messages[reason] || 'Connection failed (' + reason + ')';
  }
  return { serviceStatus, KEY, DEFAULTS, sanitize, get, set, backendAllowed };
});
