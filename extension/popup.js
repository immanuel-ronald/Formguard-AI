(async function () {
  'use strict';
  const { h, logo, gauge, COLORS } = window.FG; const S = window.FormGuardSettings;
  const app = document.getElementById('app');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let settings = await S.get();
  const key = tab ? 'tab:' + tab.id : null;
  // tab.url is only visible with activeTab; if it is unavailable assume scannable and let the scan state decide.
  const scannable = () => !!tab && (!tab.url || /^https?:/.test(tab.url));
  const getState = async () => key ? (await chrome.storage.session.get(key))[key] : null;
  const AI_LABEL = { off: ['AI analysis off', 'Using the local rule engine only.'], pending: ['AI analysing…', 'Waiting for the backend.'], ready: ['AI analysis active', ''], fallback: ['AI unavailable', 'Backend has no model configured; rule-based results shown.'], offline: ['AI offline', 'Backend unreachable; rule-based results shown.'] };

  async function render() {
    const st = await getState(); settings = await S.get();
    app.replaceChildren(
      h('div', { class: 'top' }, logo(28), h('h1', {}, 'FormGuard AI'), h('span', { class: 'sp' }),
        h('label', { class: 'prot' }, h('span', {}, settings.enabled ? 'Protection on' : 'Protection off'),
          h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Protection', checked: settings.enabled, onchange: async e => { await S.set({ enabled: e.target.checked }); setTimeout(render, 250); } }), h('i')))),
      !scannable() ? h('div', { class: 'empty' }, 'FormGuard can’t scan this page.', h('br'), 'It works on regular http(s) websites.') :
      !settings.enabled ? h('div', { class: 'empty' }, 'Protection is turned off. Turn it on to scan forms and get warnings.') :
      !st ? h('div', { class: 'empty' }, 'No scan yet for this tab.', h('br'), 'Reload the page or press Scan now.') : body(st),
      actions(st), h('p', { class: 'foot' }, 'Risk scores are indicators, not proof. FormGuard reads field labels and structure — never what you type.'));
  }

  function body(st) {
    const p = st.page; const col = COLORS[p.level];
    const ai = AI_LABEL[st.ai.status] || AI_LABEL.off;
    return h('div', {},
      h('div', { class: 'hero' }, gauge(p.score, p.level, 104), h('div', { class: 't' }, h('span', { class: 'chip ' + p.level }, p.forms ? p.level : 'NO FORMS'), h('div', { class: 'st' }, p.status), h('div', { class: 'host', title: st.host }, (st.protocol === 'https:' ? '🔒 ' : '⚠ ') + st.host))),
      h('div', { class: 'stats' }, stat(p.forms, 'Forms'), stat(p.sensitiveFields, 'Sensitive fields'), stat(p.suspiciousFields, 'Suspicious fields')),
      p.topFindings.length ? h('div', { class: 'sec' }, h('h2', {}, 'Top findings'), p.topFindings.slice(0, 3).map(f => h('div', { class: 'find' }, h('i', { style: 'background:' + (COLORS[f.severity.toUpperCase()] || '#475a80') }), h('div', {}, h('b', {}, f.title), h('span', {}, f.detail.length > 110 ? f.detail.slice(0, 107) + '…' : f.detail))))) : null,
      h('div', { class: 'sec' }, h('h2', {}, 'Recommended'), h('ul', { class: 'rec' }, p.recommendations.slice(0, 2).map(r => h('li', {}, r)))),
      h('div', { class: 'ai' }, h('div', { class: 'tx' }, h('b', {}, st.ai.status !== 'off' ? (AI_LABEL[st.ai.status] || ai)[0] : 'AI contextual analysis'), st.ai.note || ai[1], h('div', { class: 'muted', style: 'margin-top:2px' }, 'Sends field labels (never values) to your FormGuard backend.')),
        h('span', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', 'aria-label': 'AI analysis', checked: settings.aiEnabled, onchange: async e => { await S.set({ aiEnabled: e.target.checked }); } }), h('i'))));
  }
  const stat = (n, l) => h('div', { class: 'stat' }, h('b', {}, n), h('span', {}, l));

  function actions(st) {
    const scan = h('button', { class: 'btn primary', onclick: async () => { scan.disabled = true; scan.firstChild.classList.add('spin'); try { await chrome.tabs.sendMessage(tab.id, { type: 'FG_RESCAN' }); } catch (e) { } setTimeout(async () => { await render(); }, 900); } }, h('span', { 'aria-hidden': 'true' }, '⟳'), 'Scan now');
    const det = h('button', { class: 'btn', onclick: () => chrome.tabs.create({ url: chrome.runtime.getURL('details.html?tabId=' + (tab ? tab.id : '')) }) }, 'Detailed analysis');
    if (!scannable()) scan.disabled = true;
    return h('div', { class: 'actions' }, scan, det);
  }

  chrome.storage.onChanged.addListener((ch, area) => { if ((area === 'session' && key && ch[key]) || (area === 'local' && ch[S.KEY])) render(); });
  render();
})();
