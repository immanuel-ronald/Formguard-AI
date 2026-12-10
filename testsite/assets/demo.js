// Test-site helper: NOTHING is ever sent anywhere. Every form submission is cancelled here (bubble phase,
// after FormGuard's capture-phase check) and a banner shows what URL the browser WOULD have posted to.
document.addEventListener('submit', function (e) {
  e.preventDefault();
  var f = e.target, box = document.getElementById('demo-result');
  if (!box) { box = document.createElement('div'); box.id = 'demo-result'; f.parentNode.appendChild(box); }
  box.style.display = 'block';
  box.textContent = 'Demo: submission reached the page (no data was sent). Target would have been: ' + (f.getAttribute('action') || '(this page)');
});
