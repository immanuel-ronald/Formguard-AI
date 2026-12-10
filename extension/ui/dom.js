/* Tiny DOM helpers. Everything goes through textContent – page-derived strings are untrusted. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function h(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v; else if (k === 'style') n.style.cssText = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
    return n;
  }
  function svg(tag, attrs, ...kids) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v); kids.forEach(k => n.append(k)); return n; }
  const COLORS = { LOW: '#22c55e', MEDIUM: '#f59e0b', HIGH: '#ef4444', CRITICAL: '#ff3b5c' };
  function logo(size) {
    return svg('svg', { viewBox: '0 0 32 32', width: size, height: size, 'aria-hidden': 'true' },
      svg('defs', {}, (() => { const g = svg('linearGradient', { id: 'lg' + size, x1: '0', y1: '0', x2: '1', y2: '1' }); g.append(svg('stop', { offset: '0', 'stop-color': '#2f7bff' }), svg('stop', { offset: '1', 'stop-color': '#22d3ee' })); return g; })()),
      svg('path', { d: 'M16 2.5 5 6.8v8.1c0 6.6 4.5 11.9 11 14.6 6.5-2.7 11-8 11-14.6V6.8L16 2.5z', fill: '#0d1630', stroke: `url(#lg${size})`, 'stroke-width': '2', 'stroke-linejoin': 'round' }),
      svg('rect', { x: '10', y: '10', width: '12', height: '3', rx: '1.5', fill: `url(#lg${size})` }), svg('rect', { x: '10', y: '15', width: '12', height: '3', rx: '1.5', fill: '#5b78b5' }),
      svg('path', { d: 'M12.5 21.5l2.3 2.2 4.8-5', fill: 'none', stroke: '#22d3ee', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  }
  function gauge(score, level, size) {
    const r = size / 2 - 9, c = 2 * Math.PI * r, col = COLORS[level] || '#64748b';
    const ring = svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: col, 'stroke-width': '9', 'stroke-linecap': 'round', 'stroke-dasharray': c, 'stroke-dashoffset': c, transform: `rotate(-90 ${size / 2} ${size / 2})` });
    requestAnimationFrame(() => { ring.style.transition = 'stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)'; ring.setAttribute('stroke-dashoffset', c * (1 - Math.max(0, Math.min(100, score)) / 100)); });
    const t = svg('text', { x: size / 2, y: size / 2 + 2, 'text-anchor': 'middle', 'font-size': size * 0.3, 'font-weight': '700', fill: '#e6edf7' }); t.textContent = String(score);
    const s = svg('text', { x: size / 2, y: size / 2 + size * 0.17, 'text-anchor': 'middle', 'font-size': size * 0.1, fill: '#8fa0bd' }); s.textContent = '/ 100';
    return svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img', 'aria-label': `Risk score ${score} out of 100, ${level}` }, svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#1b2845', 'stroke-width': '9' }), ring, t, s);
  }
  window.FG = { h, svg, logo, gauge, COLORS };
})();
