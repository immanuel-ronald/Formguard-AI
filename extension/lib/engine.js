/* FormGuard AI – deterministic security + risk engine (pure functions, no DOM, no network).
 * Runs inside the content script and under Node for tests. AI results can only ADD risk (mergeAI). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FormGuardEngine = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  // ---------------------------------------------------------------- taxonomy
  const CATS = {
    academic_id: { label: 'Academic identifier', sens: 35, misuse: 'links the submission to a student record' },
    password:    { label: 'Password', sens: 70, misuse: 'could let someone take over your account if it is captured or reused elsewhere' },
    otp:         { label: 'One-time passcode (OTP)', sens: 75, misuse: 'can be used to approve logins or payments in your name' },
    aadhaar:     { label: 'Aadhaar number', sens: 90, misuse: 'is a permanent national ID that can enable identity fraud and fake KYC' },
    pan:         { label: 'PAN (tax ID)', sens: 80, misuse: 'can be used for financial identity fraud' },
    gov_id:      { label: 'Government ID number', sens: 90, misuse: 'can enable identity theft' },
    card_number: { label: 'Card number', sens: 90, misuse: 'can be used for fraudulent payments' },
    card_cvv:    { label: 'Card CVV / PIN', sens: 92, misuse: 'together with a card number lets someone authorise payments' },
    card_expiry: { label: 'Card expiry date', sens: 50, misuse: 'is one of the details needed for card-not-present fraud' },
    bank_account:{ label: 'Bank account / UPI', sens: 85, misuse: 'can be used for unauthorised debits or targeted fraud' },
    financial:   { label: 'Income / financial details', sens: 60, misuse: 'can be used for profiling or targeted scams' },
    health:      { label: 'Health information', sens: 75, misuse: 'is highly personal and can be used for profiling or discrimination' },
    dob:         { label: 'Date of birth', sens: 45, misuse: 'helps identity thieves answer security questions' },
    address:     { label: 'Address / location details', sens: 40, misuse: 'reveals where you live or receive mail' },
    location:    { label: 'Precise location', sens: 40, misuse: 'reveals where you are' },
    phone:       { label: 'Phone number', sens: 35, misuse: 'can be used for spam, SIM-swap or phishing attempts' },
    demographic: { label: 'Personal attributes', sens: 30, misuse: 'can be used for profiling' },
    email:       { label: 'Email address', sens: 15, misuse: 'can be used for marketing or phishing' },
    name:        { label: 'Name', sens: 10, misuse: 'identifies you' },
    username:    { label: 'Username', sens: 10, misuse: 'identifies your account' },
    free_text:   { label: 'Free text', sens: 8, misuse: 'may collect whatever you type' },
    other:       { label: 'Other field', sens: 5, misuse: '' }
  };
  const CRED = ['password', 'otp', 'card_number', 'card_cvv', 'aadhaar', 'pan', 'bank_account', 'gov_id'];

  const PURPOSES = {
    assignment: { label: 'Academic assignment', expected: ['name', 'academic_id', 'free_text'], plausible: ['email'] },
    student: { label: 'Student registration', expected: ['name', 'academic_id', 'email'], plausible: ['phone', 'address', 'dob'] },
    job: { label: 'Job application', expected: ['name', 'email', 'phone', 'free_text'], plausible: ['address'] },
    event: { label: 'Event registration', expected: ['name', 'email'], plausible: ['phone', 'free_text'] },
    login:      { label: 'Sign-in', expected: ['username', 'email', 'password', 'otp'], plausible: ['phone'] },
    signup:     { label: 'Account registration', expected: ['name', 'email', 'password', 'username', 'phone'], plausible: ['dob', 'address', 'demographic', 'otp', 'free_text'] },
    newsletter: { label: 'Newsletter / email subscription', expected: ['email'], plausible: ['name', 'free_text'] },
    contact:    { label: 'Contact / enquiry', expected: ['name', 'email', 'phone', 'free_text'], plausible: ['address', 'username'] },
    checkout:   { label: 'Checkout / payment', expected: ['name', 'email', 'phone', 'address', 'card_number', 'card_cvv', 'card_expiry', 'otp', 'free_text'], plausible: ['location', 'username', 'password'] },
    banking:    { label: 'Online banking', expected: ['username', 'password', 'otp', 'bank_account', 'card_number', 'card_cvv', 'card_expiry', 'email', 'phone', 'name'], plausible: ['pan', 'dob', 'address', 'aadhaar', 'gov_id', 'financial'] },
    government: { label: 'Government service / registration', expected: ['name', 'email', 'phone', 'address', 'dob', 'aadhaar', 'pan', 'gov_id', 'otp', 'password', 'username', 'demographic'], plausible: ['bank_account', 'financial', 'free_text', 'location', 'health'] },
    healthcare: { label: 'Healthcare / appointment', expected: ['name', 'email', 'phone', 'dob', 'health', 'address', 'demographic'], plausible: ['gov_id', 'aadhaar', 'free_text'] },
    survey:     { label: 'Survey / feedback', expected: ['free_text', 'email', 'name'], plausible: ['demographic', 'dob'] },
    search:     { label: 'Search', expected: ['other', 'free_text'], plausible: [] },
    unknown:    { label: 'Unclear purpose', expected: ['name', 'email', 'username', 'password', 'phone', 'free_text', 'other'], plausible: ['address', 'dob', 'demographic', 'otp', 'location'] }
  };
  const FACTOR = { expected: 0.08, plausible: 0.25, unverified: 0.35, unexpected: 0.7 };

  function levelFor(score) { return score >= 80 ? 'CRITICAL' : score >= 60 ? 'HIGH' : score >= 30 ? 'MEDIUM' : 'LOW'; }
  function relevanceFor(cat, purposeId) {
    const P = PURPOSES[purposeId] || PURPOSES.unknown;
    if (P.expected.includes(cat)) return 'expected';
    if (P.plausible.includes(cat)) return 'plausible';
    return purposeId === 'unknown' ? 'unverified' : 'unexpected';
  }

  // ------------------------------------------------------------ classification
  function norm(s) {
    return String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[_\-.\[\]\/:]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const AC_MAP = {
    'current-password': 'password', 'new-password': 'password', 'one-time-code': 'otp',
    'cc-number': 'card_number', 'cc-csc': 'card_cvv', 'cc-exp': 'card_expiry', 'cc-exp-month': 'card_expiry', 'cc-exp-year': 'card_expiry',
    'cc-name': 'name', 'bday': 'dob', 'bday-day': 'dob', 'bday-month': 'dob', 'bday-year': 'dob', 'email': 'email', 'tel': 'phone', 'tel-national': 'phone',
    'name': 'name', 'given-name': 'name', 'family-name': 'name', 'additional-name': 'name', 'username': 'username',
    'street-address': 'address', 'address-line1': 'address', 'address-line2': 'address', 'address-level1': 'address', 'address-level2': 'address', 'postal-code': 'address', 'country': 'address', 'country-name': 'address'
  };
  const RULES = [
    ['academic_id', /\b(reg(istration)?|roll|enrol(l)?ment) (number|no|num)\b|\bstudent id\b/],
    ['aadhaar', /aadh?a+r|adhaar|aadhar|uidai|\buid\b|\bvid\b/],
    ['pan', /\bpan\b|permanent account/],
    ['gov_id', /\bssn\b|social security|passport|driving licen[cs]e|driver'?s licen[cs]e|\bdl no\b|voter id|\bepic\b|national id|\bnin\b|tax id|government id|govt id|id proof|identity (number|proof)|ration card/],
    ['card_cvv', /\bcvv2?\b|\bcvc2?\b|\bcsc\b|\bcid\b|card verification|(card|cc|credit|debit).{0,12}security code|(atm|debit|card|upi|m ?pin|transaction) pin|\bmpin\b/],
    ['card_expiry', /expir|valid (thru|through|till)|\bmm ?yy\b|\bexp (date|month|year)\b|\bcc exp/],
    ['name', /name on card|card ?holder|cc name/],
    ['card_number', /card ?(number|no|num)\b|\bcc ?(number|num|no)\b|\bccnum|credit card|debit card|cardnumber|\bpan number\b/],
    ['bank_account', /bank account|account (number|no|num)|\bacct\b|\biban\b|\bifsc\b|routing number|\bswift\b|\bmicr\b|\bupi\b|net ?banking|beneficiary|sort code|bank (name|details|branch)/],
    ['otp', /\botp\b|one time (pass|code|pin)|verification code|sms code|authenticator|\b2fa\b|\bmfa\b|security code|passcode/],
    ['password', /\b(password|passwd|pwd|passphrase|pass)\b/],
    ['health', /diagnos|medical|health|allerg|medication|prescription|disease|illness|symptom|blood (group|type)|disabilit|pregnan|\bhiv\b|treatment|patient/],
    ['dob', /\bdob\b|date of birth|birth ?date|birthday|\bbday\b|\bborn\b|year of birth/],
    ['location', /geo ?location|latitude|longitude|\blat\b|\blng\b|\bgps\b|current location|your location|coordinates/],
    ['phone', /phone|mobile|\btel\b|telephone|whatsapp|contact (no|number)|\bcell\b|\bmsisdn\b/],
    ['email', /\be ?mail\b|\bemail\b/],
    ['address', /address|street|\bcity\b|\btown\b|\bstate\b|province|\bzip\b|postal|pin ?code|pincode|country|locality|landmark|apartment|\bflat\b|district|\bvillage\b/],
    ['financial', /income|salary|annual (income|revenue)|net worth|credit score|cibil|\bloan\b|\bctc\b|earnings/],
    ['demographic', /gender|\bsex\b|religion|\bcaste\b|ethnic|\brace\b|marital|nationality|\bobc\b|\bsc ?st\b/],
    ['username', /user ?name|user ?id|\blogin( id)?\b|userid|\bhandle\b/],
    ['name', /(^| )(full |first |last |sur |given |family |middle |your |contact |customer |recipient |billing |candidate |applicant )?name( |$)|\bf ?name\b|\bl ?name\b|\bfullname\b|\bsurname\b/]
  ];
  const NAME_EXCLUDE = /user ?name|company|business|organi[sz]ation|file ?name|domain|store|shop|product|coupon|promo|school|college|bank/;

  function classifyField(f) {
    const acTokens = String(f.autocomplete || '').toLowerCase().split(/\s+/).filter(Boolean);
    for (const t of acTokens) if (AC_MAP[t]) return AC_MAP[t];
    const type = String(f.type || 'text').toLowerCase();
    const hay = norm([f.name, f.id, f.label, f.placeholder, f.options].filter(Boolean).join(' '));
    for (const [cat, re] of RULES) {
      if (re.test(hay)) {
        if (cat === 'name' && NAME_EXCLUDE.test(hay)) continue;
        if (cat === 'password' && type !== 'password' && /\bpass\b/.test(hay) && !/(password|passwd|pwd)/.test(hay)) continue;
        return cat;
      }
    }
    if (type === 'password') return 'password';
    if (type === 'email') return 'email';
    if (type === 'tel') return 'phone';
    if (type === 'textarea' || f.tag === 'textarea') return 'free_text';
    return 'other';
  }
  function decorateField(f) {
    const cat = classifyField(f);
    const parts = String(f.label || '').split(/\s+(?:and|&)\s+|[,/]/i);
    const categories = [...new Set([cat, ...parts.map(label => classifyField({ label }))])].filter(c => c !== 'other');
    if (!categories.length) categories.push(cat);
    const primary = categories.reduce((a, b) => CATS[a].sens >= CATS[b].sens ? a : b);
    return Object.assign({}, f, { category: primary, categories, categoryLabel: categories.map(c => CATS[c].label).join(' + '), sensitivity: CATS[primary].sens });
  }

  // ------------------------------------------------------------- URL analysis
  const TWO_LEVEL = ['co.in', 'gov.in', 'nic.in', 'ac.in', 'edu.in', 'org.in', 'net.in', 'res.in', 'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'co.nz', 'co.jp', 'com.br', 'co.za', 'com.sg', 'com.cn'];
  function isIp(h) { return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':'); }
  function isLocal(h) { return h === 'localhost' || h.endsWith('.localhost') || /^127\./.test(h) || h === '[::1]' || h === '::1'; }
  function registrable(host) {
    host = String(host || '').toLowerCase();
    if (!host || isIp(host)) return host;
    const p = host.split('.');
    if (p.length <= 2) return host;
    const last2 = p.slice(-2).join('.');
    return TWO_LEVEL.includes(last2) ? p.slice(-3).join('.') : last2;
  }
  const SUSP_TLD = new Set(['xyz', 'top', 'click', 'zip', 'mov', 'tk', 'ml', 'ga', 'cf', 'gq', 'work', 'rest', 'country', 'kim', 'loan', 'men', 'icu', 'cyou', 'buzz', 'monster', 'cam', 'support', 'download', 'review', 'party', 'stream']);
  const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc']);
  const KNOWN_SERVICES = {
    'stripe.com': 'Stripe', 'paypal.com': 'PayPal', 'razorpay.com': 'Razorpay', 'paytm.com': 'Paytm', 'payu.in': 'PayU', 'ccavenue.com': 'CCAvenue',
    'billdesk.com': 'BillDesk', 'cashfree.com': 'Cashfree', 'braintreegateway.com': 'Braintree', 'adyen.com': 'Adyen', 'squareup.com': 'Square',
    'mailchimp.com': 'Mailchimp', 'list-manage.com': 'Mailchimp', 'hubspot.com': 'HubSpot', 'hsforms.com': 'HubSpot', 'convertkit.com': 'ConvertKit',
    'substack.com': 'Substack', 'sendgrid.net': 'SendGrid', 'klaviyo.com': 'Klaviyo', 'mailerlite.com': 'MailerLite', 'formspree.io': 'Formspree',
    'google.com': 'Google', 'microsoftonline.com': 'Microsoft', 'apple.com': 'Apple'
  };
  const PHISHY_WORDS = /(login|verify|secure|update|account|confirm|wallet|signin|kyc|support|helpdesk)/;

  function platformFor(host, path) {
    if (host === 'docs.google.com' && /^\/forms(?:\/|$)/.test(path)) return 'Google Forms';
    if (['forms.office.com', 'forms.microsoft.com', 'forms.cloud.microsoft'].includes(host)) return 'Microsoft Forms';
    for (const [domain, name] of [['typeform.com', 'Typeform'], ['jotform.com', 'Jotform'], ['surveymonkey.com', 'SurveyMonkey']]) {
      if (host === domain || host.endsWith('.' + domain)) return name;
    }
    return null;
  }

  function analyzeDestination(actionRaw, page) {
    const base = page.baseUrl || page.url || 'http://localhost/';
    let pageU; try { pageU = new URL(base); } catch (e) { pageU = new URL('http://localhost/'); }
    const out = { display: '', scheme: pageU.protocol.replace(':', ''), host: pageU.hostname, sameOrigin: true, sameSite: true, insecure: false, flags: [], knownService: null, kind: 'same-page', suspicious: false };
    let u = null;
    if (actionRaw && String(actionRaw).trim()) {
      const raw = String(actionRaw).trim();
      try { u = new URL(raw, base); } catch (e) { out.flags.push('malformed-url'); out.kind = 'malformed'; out.display = raw.slice(0, 80); out.suspicious = true; return out; }
    }
    if (!u) {
      out.insecure = pageU.protocol === 'http:' && !isLocal(pageU.hostname);
      out.display = pageU.origin + pageU.pathname;
      return out;
    }
    out.scheme = u.protocol.replace(':', '');
    if (!['http:', 'https:'].includes(u.protocol)) {
      out.host = u.protocol;
      out.kind = u.protocol === 'javascript:' ? 'script' : 'non-http';
      out.display = u.protocol + (u.protocol === 'mailto:' ? u.pathname.replace(/^[^@]*@/, '*@') : '…');
      if (u.protocol === 'javascript:') { out.display = 'javascript: handler (handled by page script)'; out.sameOrigin = true; return out; }
      out.sameOrigin = false; out.sameSite = false;
      if (u.protocol === 'data:' || u.protocol === 'blob:') { out.flags.push('data-scheme'); out.suspicious = true; }
      if (u.protocol === 'mailto:') out.flags.push('mailto');
      return out;
    }
    const h = u.hostname.toLowerCase();
    out.host = h;
    out.display = (u.origin + u.pathname).slice(0, 120) + (u.search ? '?…' : '');
    out.sameOrigin = u.origin === pageU.origin;
    out.sameSite = registrable(h) === registrable(pageU.hostname);
    out.kind = out.sameOrigin ? 'same-origin' : out.sameSite ? 'same-site' : 'cross-site';
    out.insecure = u.protocol === 'http:' && !isLocal(h);
    if (out.insecure) out.flags.push('http');
    const svc = KNOWN_SERVICES[registrable(h)] || KNOWN_SERVICES[h];
    if (svc && !out.sameSite) out.knownService = svc;
    if (isIp(h) && !isLocal(h)) out.flags.push('ip-host');
    if (h.split('.').some(l => l.startsWith('xn--'))) out.flags.push('punycode');
    const tld = h.split('.').pop();
    if (SUSP_TLD.has(tld) && !out.sameSite) out.flags.push('suspicious-tld');
    if (SHORTENERS.has(registrable(h))) out.flags.push('url-shortener');
    if (h.split('.').length >= 5) out.flags.push('many-subdomains');
    if (!out.sameSite && !svc && (h.match(/-/g) || []).length >= 2 && PHISHY_WORDS.test(h)) out.flags.push('phishy-hostname');
    out.suspicious = out.flags.some(f => ['ip-host', 'punycode', 'suspicious-tld', 'url-shortener', 'data-scheme', 'phishy-hostname'].includes(f));
    return out;
  }
  function destRank(d) { return (d.suspicious ? 100 : 0) + (d.insecure ? 40 : 0) + (d.kind === 'cross-site' && !d.knownService ? 20 : 0) + (d.kind === 'non-http' ? 10 : 0); }
  function pickDestination(list) { return list.sort((a, b) => destRank(b) - destRank(a))[0]; }

  // --------------------------------------------------------- brand / phishing
  const BRANDS = [
    { n: 'PayPal', k: ['paypal'], d: ['paypal.com', 'paypal.me'] },
    { n: 'Google', k: ['google', 'gmail'], d: ['google.com', 'google.co.in', 'gmail.com', 'youtube.com'] },
    { n: 'Microsoft', k: ['microsoft', 'outlook', 'office 365'], d: ['microsoft.com', 'live.com', 'office.com', 'microsoftonline.com', 'outlook.com'] },
    { n: 'Apple', k: ['apple id', 'icloud'], d: ['apple.com', 'icloud.com'] },
    { n: 'Amazon', k: ['amazon'], d: ['amazon.com', 'amazon.in', 'amazon.co.uk'] },
    { n: 'Facebook', k: ['facebook'], d: ['facebook.com', 'fb.com'] },
    { n: 'Instagram', k: ['instagram'], d: ['instagram.com'] },
    { n: 'Netflix', k: ['netflix'], d: ['netflix.com'] },
    { n: 'State Bank of India', k: ['sbi', 'state bank of india', 'onlinesbi'], d: ['sbi.co.in', 'onlinesbi.sbi', 'onlinesbi.com', 'sbi.bank.in'] },
    { n: 'HDFC Bank', k: ['hdfc'], d: ['hdfcbank.com'] },
    { n: 'ICICI Bank', k: ['icici'], d: ['icicibank.com'] },
    { n: 'Axis Bank', k: ['axis bank'], d: ['axisbank.com'] },
    { n: 'Paytm', k: ['paytm'], d: ['paytm.com'] },
    { n: 'PhonePe', k: ['phonepe'], d: ['phonepe.com'] },
    { n: 'IRCTC', k: ['irctc'], d: ['irctc.co.in'] },
    { n: 'Income Tax Department', k: ['income tax'], d: ['incometax.gov.in'] },
    { n: 'UIDAI', k: ['uidai'], d: ['uidai.gov.in'] },
    { n: 'Flipkart', k: ['flipkart'], d: ['flipkart.com'] }
  ];
  const URGENCY = /(account (has been |is |will be )?(suspended|locked|limited|blocked|deactivated)|verify (your )?(account|identity|details) (immediately|now|within|urgently)|urgent(ly)?|immediate action|within 24 hours|final warning|kyc (update|expired|pending|verification))/i;
  function detectBrand(page, formMeta, host) {
    const ctx = norm([page.title, (page.headings || []).join(' '), formMeta.heading].join(' ')).replace(/\b(with|via|using|by|through|powered by)\s+[a-z0-9 ]{0,20}/g, ' ');
    const reg = registrable(host);
    for (const b of BRANDS) {
      const official = b.d.some(d => reg === d || host === d || host.endsWith('.' + d)) || (/\.gov\.in$|\.nic\.in$/.test(host) && /income tax|uidai/.test(b.k.join(' ')));
      if (official) continue;
      const inCtx = b.k.some(k => new RegExp('\\b' + k.replace(/ /g, '\\s+') + '\\b').test(ctx));
      const compact = host.replace(/-/g, '');
      const look = b.k.filter(k => k.length >= 4 && !k.includes(' ')).some(k => compact.includes(k));
      if (inCtx || look) return { brand: b.n, inContext: inCtx, lookalikeHost: look };
    }
    return null;
  }

  // ------------------------------------------------------------ purpose guess
  function count(re, text) { const m = text.match(new RegExp(re.source, 'gi')); return m ? m.length : 0; }
  function inferPurpose(meta, page, fields) {
    const vis = fields.filter(f => !f.hidden);
    const cats = vis.map(f => f.category);
    const nPass = vis.filter(f => f.type === 'password').length;
    const ctx = norm([page.title, (page.headings || []).join(' '), meta.heading, (meta.submitLabels || []).join(' '), page.pathname, page.host].join(' '));
    const full = ctx + ' ' + norm(meta.textSnippet || '');
    const ev = {}; const sc = {};
    const add = (id, pts, why) => { sc[id] = (sc[id] || 0) + pts; (ev[id] = ev[id] || []).push(why); };
    let m;
    if ((m = count(/newsletter|subscribe|subscription|mailing list|stay (up to date|updated|in the loop)|get (our )?(updates|news)|weekly digest|join (our|the) (list|community)/, full))) add('newsletter', Math.min(m, 2) * 3, 'subscription wording');
    if (cats.includes('email') && vis.filter(f => !['checkbox', 'radio'].includes(f.type)).length <= 2 && sc.newsletter) add('newsletter', 2, 'very short form');
    if (nPass === 1 && vis.length <= 4) add('login', 3, 'single password field');
    if (count(/log ?in|sign ?in|welcome back|forgot password/, full)) add('login', 3, 'sign-in wording');
    if (count(/sign ?up|register|registration|create (an |your )?account|join now|new (user|account)/, full)) add('signup', 3, 'registration wording');
    if (nPass >= 2) add('signup', 3, 'password confirmation');
    if (cats.includes('card_number') || cats.includes('card_cvv')) add('checkout', 5, 'card fields present');
    if (count(/checkout|payment|billing|order summary|place order|pay now|cart|shipping/, full)) add('checkout', 3, 'payment wording');
    if (count(/net ?banking|internet banking|online banking|\bbank\b|account balance/, ctx)) add('banking', 4, 'banking wording in page title/headings');
    let gov = count(/government|govt|\bgov\b|ministry|e governance|citizen|national portal|\bnic\b|municipal|panchayat|scheme|digilocker|income tax|passport seva|department of/, ctx);
    if (gov) add('government', 4, 'government wording in page title/headings');
    if (/\.(gov|nic)\.in$|\.gov$|\.gov\.[a-z]{2}$/.test(page.host || '')) add('government', 6, 'government domain');
    if (count(/patient|appointment|clinic|hospital|doctor|medical|healthcare|telemedicine/, ctx)) add('healthcare', 3, 'healthcare wording');
    if (count(/contact us|get in touch|enquiry|inquiry|support request|write to us|message us|send message/, full)) add('contact', 3, 'contact wording');
    if (meta.hasTextarea) add('contact', 2, 'message box');
    if (count(/survey|questionnaire|poll|feedback form/, full)) add('survey', 3, 'survey wording');
    if (vis.length === 1 && (vis[0].type === 'search' || /search/.test(norm(vis[0].name + ' ' + vis[0].label + ' ' + vis[0].placeholder)) || /search/.test(ctx))) add('search', 4, 'single search box');
    const clues = full + ' ' + norm(vis.map(f => f.label).join(' '));
    for (const [id, pattern] of [
      ['assignment', /\b(assignment|coursework|homework)\b/],
      ['student', /\b(student registration|student enrol+l?ment|course registration)\b/],
      ['job', /\b(job application|apply for (a |this )?(job|position)|upload (your )?(cv|resume))\b/],
      ['event', /\b(event registration|register for (the |an? )?(event|conference|workshop)|rsvp)\b/]
    ]) {
      const match = clues.match(pattern);
      if (match) add(id, 5, 'Wording: ' + match[0]);
    }
    if (sc.assignment && cats.includes('academic_id')) add('assignment', 2, 'student identifier requested');
    const order = ['assignment', 'student', 'job', 'event', 'checkout', 'government', 'banking', 'healthcare', 'signup', 'login', 'newsletter', 'contact', 'survey', 'search'];
    let best = 'unknown', bs = 0;
    for (const id of order) if ((sc[id] || 0) > bs) { best = id; bs = sc[id]; }
    if (bs < 3) best = 'unknown';
    if ((best === 'login' || best === 'signup') && (sc.government || 0) >= 4) best = 'government';
    if ((best === 'login' || best === 'signup') && (sc.banking || 0) >= 4) best = 'banking';
    return { id: best, label: PURPOSES[best].label, confidence: best === 'unknown' ? 'low' : bs >= 6 ? 'high' : bs >= 4 ? 'medium' : 'low', evidence: (ev[best] || []).slice(0, 3) };
  }

  // ----------------------------------------------------------- consent logic
  const C_MARKETING = /newsletter|promotion|offers?|marketing|deals|updates|communications?|e ?mails? me|sms|whatsapp|notifications?|receive|subscribe/;
  const C_SHARING = /\bshare\b|third[- ]part|partners?|affiliates?|advertis|\bsell\b|disclose|trusted/;
  const C_TERMS = /terms|conditions|privacy|\bagree\b|\baccept\b|consent/;
  const C_BENIGN = /remember me|keep me (signed|logged)|stay (signed|logged)|show password|i am not a robot/;
  const C_MISLEAD = [
    /(un-?check|un-?tick|deselect|clear)\b.{0,50}\b(if|to)\b.{0,50}\b(not|don'?t|do not|opt|decline|avoid|stop)\b/,
    /\b(do not|don'?t|no)\b.{0,30}\b(do not|don'?t|not|never)\b.{0,30}\b(want|wish|receive|share|contact)/,
    /(opt[- ]?out|unsubscribe).{0,40}(un-?check|un-?tick)|(un-?check|un-?tick).{0,40}(opt[- ]?out|unsubscribe)/
  ];
  function analyzeConsents(list) {
    return (list || []).map(c => {
      const t = norm(c.text);
      const kind = C_BENIGN.test(t) ? 'benign' : C_SHARING.test(t) && !/privacy policy/.test(t.replace(/share/g, '')) ? 'sharing' : C_MARKETING.test(t) ? 'marketing' : C_TERMS.test(t) ? 'terms' : 'other';
      const flags = [];
      if (kind !== 'benign') {
        if (c.preselected && (kind === 'marketing' || kind === 'sharing')) flags.push(kind === 'sharing' ? 'preselected-sharing' : 'preselected-marketing');
        if (C_MISLEAD.some(re => re.test(t))) flags.push('misleading-wording');
        if ((C_MARKETING.test(t) || C_SHARING.test(t)) && /terms|conditions|privacy policy/.test(t)) flags.push('bundled');
        if (c.required && (kind === 'marketing' || kind === 'sharing')) flags.push('required-marketing');
      }
      return { text: String(c.text || '').slice(0, 300), kind, preselected: !!c.preselected, required: !!c.required, flags };
    });
  }

  // ---------------------------------------------------------- hidden handling
  const BENIGN_HIDDEN = /^(_?csrf\w*|csrfmiddlewaretoken|_?token|authenticity_token|nonce|__\w+|form[_-]?(id|build[_-]?id|token|key|name)|_wp\w*|_method|action|op|lang|locale|version|captcha\w*|g-recaptcha-response|recaptcha\w*|cf-turnstile-response|h-captcha-response|utm_\w+|source|ref|campaign|timestamp|ts|submit\w*|page|step|fvv|draftresponse|pagehistory|fbzx|partialresponse|dlut|sentinel|entry\.\d+_sentinel|entry_\d+_sentinel|__\w+|wpnonce|form_?version|honeypot_time|jetpack\w*|gform_\w+|input_\d+_sentinel)$/i;
  const HONEYPOT = /honey|\bhp\b|trap|spam|leave blank|do not fill|\bfax\b|homepage|website|\burl\b|address 2|phone 2/;
  const TRACKING = /finger ?print|canvas|device (id|info)|screen|resolution|timezone|\btz\b|geo|latitude|longitude|ip addr|user ?agent|browser|plugins|webgl|battery|fonts?/;
  const REDIRECT = /redirect|return|next|continue|goto|callback|success|thank/;

  // ------------------------------------------------------------ main analysis
  function sevFor(p) { return p >= 40 ? 'critical' : p >= 25 ? 'high' : p >= 12 ? 'medium' : p >= 5 ? 'low' : 'info'; }
  function listJoin(a) { return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  function analyzeForm(meta, page) {
    const fields = (meta.fields || []).map(decorateField);
    const purpose = inferPurpose(meta, page, fields);
    const P = PURPOSES[purpose.id];
    const dest = pickDestination([meta.actionRaw].concat(meta.altActions || []).map(a => analyzeDestination(a, page)));
    const host = String(page.host || '').toLowerCase();
    const findings = [];
    const crit = [];
    const add = (id, title, detail, points, extra) => { if (points > 0 || (extra && extra.keep)) findings.push(Object.assign({ id, title, detail, points, severity: sevFor(points), source: 'rules', fieldRefs: [] }, extra || {})); };

    const relevant = fields.filter(f => !(f.hidden && f.hiddenKind === 'type' && f.sensitivity < 15 && BENIGN_HIDDEN.test(f.name || '')));
    const shown = fields.filter(f => !f.hidden);
    const concealed = fields.filter(f => f.hidden && f.hiddenKind === 'concealed');
    const sensFields = relevant.filter(f => f.sensitivity >= 50 && (!f.hidden || f.hiddenKind !== 'collapsed'));
    const hasSens = sensFields.length > 0;
    const hasCred = relevant.some(f => CRED.includes(f.category) && !(f.hidden && f.hiddenKind === 'collapsed'));
    const hasPassword = shown.some(f => f.category === 'password');

    // --- per-field relevance + points
    let routine = 0;
    for (const f of shown) {
      f.relevance = relevanceFor(f.category, purpose.id);
      const pts = Math.round(f.sensitivity * FACTOR[f.relevance]);
      f.points = pts; f.reasons = [];
      const cat = CATS[f.category];
      if (purpose.id === 'assignment' && f.categories.includes('academic_id')) f.reasons.push('A registration number can associate submitted work with a student record. Verify the creator with your institution.');
      if (f.relevance === 'unexpected') f.reasons.push(`${f.categoryLabel} is not normally needed for a ${P.label.toLowerCase()} form${cat.misuse ? ' — it ' + cat.misuse : ''}.`);
      else if (f.relevance === 'unverified') f.reasons.push(`${f.categoryLabel} was requested but the form's purpose is unclear, so its relevance can't be confirmed.`);
      else if (f.relevance === 'plausible') f.reasons.push(`${f.categoryLabel} is optional or only sometimes needed for ${P.label.toLowerCase()}; share it only if you're comfortable.`);
      else if (f.sensitivity >= 60) f.reasons.push(`Expected for ${P.label.toLowerCase()}, but still sensitive — make sure you trust this site and the connection is secure.`);
      if (pts >= 5) add('field:' + f.ref, `${f.label || f.categoryLabel} requested`, f.reasons[0] || '', pts, { fieldRefs: [f.ref], severity: f.relevance === 'expected' ? 'low' : sevFor(pts), keep: true });
      else routine += pts;
    }
    if (routine > 0) add('routine', 'Routine fields', 'Basic fields that fit the form’s purpose.', routine, { severity: 'info' });

    // --- hidden fields
    const hid = { type: 0, concealed: 0, tracking: 0, redirect: 0, collapsed: 0 };
    let hiddenPts = 0; const hRefs = [];
    for (const f of fields.filter(x => x.hidden)) {
      const n = norm((f.name || '') + ' ' + (f.id || '') + ' ' + (f.label || ''));
      f.reasons = f.reasons || []; f.relevance = f.relevance || 'n/a';
      let p = 0;
      if (f.hiddenKind === 'concealed') {
        p = HONEYPOT.test(n) && f.sensitivity < 30 ? 5 : f.sensitivity >= 15 ? 18 : 6; hid.concealed++;
        f.reasons.push(p <= 6 ? 'Invisible input — often an anti-spam honeypot, but it is still not shown to you.' : `Invisible ${f.categoryLabel.toLowerCase()} input: browser autofill can fill fields you can't see, sending that data without you noticing.`);
      } else if (f.hiddenKind === 'collapsed') {
        p = 0; hid.collapsed++; f.reasons.push('Not currently displayed (e.g. a later step or collapsed section).');
      } else if (!BENIGN_HIDDEN.test(f.name || '') || f.sensitivity >= 15 || TRACKING.test(n)) {
        if (f.hiddenUrlHost && REDIRECT.test(n) && registrable(f.hiddenUrlHost) !== registrable(host)) { p = 15; hid.redirect++; f.reasons.push(`Hidden field points to another site (${f.hiddenUrlHost}) — the form may redirect you after submission.`); }
        else if (TRACKING.test(n)) { p = 8; hid.tracking++; f.reasons.push('Hidden field looks like it collects device or profile data.'); }
        else if (f.sensitivity >= 15) { p = 8; hid.type++; f.reasons.push(`Hidden field carries ${f.categoryLabel.toLowerCase()} data you can't see or edit.`); }
        else hid.type++;
      }
      f.hiddenRole = p ? 'Potentially suspicious hidden field' : /csrf|xsrf|nonce|authenticity/i.test(n) ? 'Possible anti-forgery mechanism' : /session|sid\b/i.test(n) ? 'Possible session field' : BENIGN_HIDDEN.test(f.name || '') ? 'Application metadata' : 'Hidden submission field';
      if (!f.reasons.length) f.reasons.push('Inferred from field metadata. Its contents and use are unverified.');
      f.points = p; hiddenPts += p; if (p >= 5) hRefs.push(f.ref);
    }
    hiddenPts = Math.min(hiddenPts, 35);
    if (hiddenPts > 0) add('hidden', 'Hidden or invisible fields', `${hid.concealed ? hid.concealed + ' field(s) are visually concealed (off-screen, transparent or tiny). ' : ''}${hid.type + hid.tracking + hid.redirect ? (hid.type + hid.tracking + hid.redirect) + ' hidden field(s) carry data or redirect targets. ' : ''}Check what they could collect.`.trim(), hiddenPts, { fieldRefs: hRefs });
    const visibleNonBenignHidden = fields.filter(f => f.hidden && f.hiddenKind === 'type' && !BENIGN_HIDDEN.test(f.name || '')).length;
    if (visibleNonBenignHidden > 15) add('hidden-many', 'Unusually many hidden fields', `${visibleNonBenignHidden} non-standard hidden fields were found.`, 8);

    // --- transport
    if (dest.insecure) {
      if (hasPassword || hasSens) { add('http', 'Data sent without encryption (HTTP)', `This form submits to ${dest.display} over plain HTTP, so anything entered could be read in transit.`, 35, { severity: 'critical' }); if (hasCred) crit.push({ id: 'insecure-credentials', title: 'Sensitive or credential fields are sent over plain HTTP' }); }
      else add('http', 'Form uses plain HTTP', `Submitting to ${dest.display} is not encrypted.`, 8);
    } else if (page.protocol === 'http:' && !isLocal(host) && hasCred) add('http-page', 'Page itself loaded over HTTP', 'A page served over HTTP can be modified in transit, even if the form posts to HTTPS.', 10);
    if ((meta.method || 'get') === 'get' && (hasPassword || sensFields.some(f => f.sensitivity >= 70)) && !dest.insecure) add('get-method', 'Sensitive data would appear in the URL (GET)', 'Forms using GET put values in the address bar, browser history and server logs.', 15);

    // --- destination
    const sensPresent = sensFields.length > 0;
    if (dest.kind === 'non-http' && dest.flags.includes('data-scheme')) add('dest-data', 'Form submits to a data/blob URL', 'This is highly unusual for a real service.', 40, { severity: 'critical' });
    else if (dest.kind === 'non-http' && dest.flags.includes('mailto')) add('dest-mailto', 'Form is sent by email (mailto:)', 'The entries would go through your email app, unencrypted.', sensPresent ? 12 : 3);
    else if (dest.suspicious) add('dest-suspicious', `Suspicious submission destination: ${dest.host}`, `Indicators: ${dest.flags.join(', ')}. The data would leave ${host || 'this site'} for a different domain.`, sensPresent ? 30 : 10);
    else if (dest.kind === 'cross-site' && !dest.knownService) add('dest-cross', `Data is sent to a different site: ${dest.host}`, `The form on ${host} submits to an unrelated domain. This is sometimes legitimate (third-party form services) but worth verifying.`, sensPresent ? 20 : 5);
    else if (dest.kind === 'cross-site' && dest.knownService && sensPresent) add('dest-known', `Submits to ${dest.knownService}`, 'A recognised third-party service; normal for payments and sign-ups.', 2, { severity: 'info' });
    if (dest.suspicious && fields.some(f => f.sensitivity >= 70 && !(f.hidden && f.hiddenKind === 'collapsed'))) crit.push({ id: 'suspicious-destination', title: 'Highly sensitive fields are sent to a suspicious destination' });

    // --- phishing indicators
    const brand = detectBrand(page, meta, host);
    const urgent = URGENCY.test(String(page.title || '') + ' ' + (page.headings || []).join(' ') + ' ' + (meta.heading || '') + ' ' + (meta.textSnippet || ''));
    if (brand && hasCred) {
      add('brand', `Looks like ${brand.brand}, but the domain isn’t`, `${brand.lookalikeHost ? 'The address contains the brand name' : 'The page uses the brand name'}, yet ${host || 'this domain'} is not an official ${brand.brand} domain.`, 25, { severity: 'high' });
      if (dest.kind === 'cross-site' || urgent || dest.insecure || brand.lookalikeHost) crit.push({ id: 'phishing-pattern', title: `Strong phishing indicators: imitates ${brand.brand} and asks for credentials` });
    }
    if (urgent && hasSens) add('urgency', 'Urgent or threatening wording', 'Messages like “account suspended” or “verify immediately” are common in phishing.', 10);
    if (hasPassword && dest.kind === 'cross-site' && !dest.knownService && !dest.suspicious) add('cred-cross', 'Password is sent to a different site', `Credentials entered on ${host} would be sent to ${dest.host}.`, 15);

    // --- combos / excess
    if (fields.some(f => f.category === 'password' && !f.hidden) && shown.some(f => ['card_number', 'card_cvv'].includes(f.category)) && !['checkout', 'banking', 'signup'].includes(purpose.id)) add('combo', 'Password and payment card requested together', 'Credentials and card details are rarely collected on the same form.', 25, { severity: 'high' });
    const personalCats = new Set(shown.filter(f => f.sensitivity >= 30).map(f => f.category));
    if ((shown.length >= 12 || personalCats.size >= 6) && ['newsletter', 'login', 'contact', 'search', 'survey', 'unknown'].includes(purpose.id)) add('excess', 'More information than the purpose needs', `${shown.length} fields covering ${personalCats.size} kinds of personal data.`, 10);

    // --- consent
    const consents = analyzeConsents(meta.consents);
    let cPts = 0; const cNotes = [];
    for (const c of consents) {
      if (c.flags.includes('preselected-sharing')) { cPts += 15; cNotes.push('Pre-ticked consent to share your data with others'); }
      if (c.flags.includes('preselected-marketing')) { cPts += 12; cNotes.push('Pre-ticked marketing consent'); }
      if (c.flags.includes('misleading-wording')) { cPts += 12; cNotes.push('Confusing or inverted opt-in wording'); }
      if (c.flags.includes('bundled')) { cPts += 8; cNotes.push('Marketing/sharing bundled with terms in one tick-box'); }
      if (c.flags.includes('required-marketing')) { cPts += 8; cNotes.push('Marketing or sharing consent is required to continue'); }
    }
    cPts = Math.min(cPts, 30);
    if (cPts > 0) add('consent', 'Questionable consent options', [...new Set(cNotes)].join('; ') + '. Consent should be a clear, separate, un-ticked choice.', cPts);
    if (hasSens && !page.hasPrivacyLink && !consents.some(c => c.kind === 'terms')) add('no-privacy', 'No privacy notice found', 'Sensitive details are requested but no privacy policy link or consent statement was found on the page.', 8);

    // --- score
    const raw = findings.reduce((s, f) => s + f.points, 0);
    let score = Math.min(100, Math.round(raw));
    if (crit.length) score = Math.max(score, 80);

    // --- field-level risk
    for (const f of fields) {
      let r = Math.round((f.sensitivity || 0) * FACTOR[f.relevance && FACTOR[f.relevance] ? f.relevance : 'expected']);
      if (f.hidden && f.hiddenKind === 'concealed' && f.sensitivity >= 15) r += 25;
      if (f.hidden && f.hiddenKind === 'type' && f.sensitivity >= 30 && !BENIGN_HIDDEN.test(f.name || '')) r += 10;
      if (f.sensitivity >= 50 && !(f.hidden && f.hiddenKind === 'collapsed')) {
        if (dest.insecure) r += 20;
        if (dest.suspicious) r += 20; else if (dest.kind === 'cross-site' && !dest.knownService) r += 10;
      }
      f.risk = Math.min(100, r); f.level = levelFor(f.risk);
      f.suspicious = f.risk >= 30 || (f.hidden && f.hiddenKind === 'concealed' && f.sensitivity >= 15);
    }

    const a = {
      platform: platformFor(host, page.pathname || ''), formId: meta.id || meta.name || ('form-' + meta.index), index: meta.index, orphan: !!meta.orphan, heading: meta.heading || '',
      purpose, destination: dest, method: meta.method || 'get', fields, consents, findings: findings.sort((x, y) => y.points - x.points), criticalFlags: crit,
      rulesScore: score, aiPoints: 0, score, level: levelFor(score), submitLabels: meta.submitLabels || [], ai: null,
      stats: {
        fields: fields.length, visibleFields: shown.length, hiddenFields: fields.filter(f => f.hidden).length,
        concealedFields: concealed.length, sensitiveFields: shown.filter(f => f.sensitivity >= 60).length, suspiciousFields: fields.filter(f => f.suspicious).length, consents: consents.length
      },
      brand: brand ? brand.brand : null, urgent
    };
    a.recommendations = recommend(a);
    a.summary = summarize(a);
    return a;
  }

  function recommend(a) {
    const r = []; const F = id => a.findings.some(f => f.id === id || f.id.startsWith(id));
    if (a.criticalFlags.length) r.push('Don’t submit this form unless you have independently verified the site — type its official address yourself instead of following a link.');
    if (F('http')) r.push('Avoid entering sensitive data on an unencrypted (HTTP) connection.');
    if (F('brand')) r.push(`Check the address bar: this page imitates ${a.brand} but isn’t on its official domain.`);
    if (F('dest-suspicious') || F('dest-cross') || F('cred-cross')) r.push(`Confirm that sending data to ${a.destination.host} is expected before continuing.`);
    const un = a.fields.filter(f => !f.hidden && f.relevance === 'unexpected');
    if (un.length) r.push(`Leave ${listJoin(un.map(f => (f.label || f.categoryLabel).replace(/[*:]+$/, '')).slice(0, 3))} blank, or ask the site why it is needed.`);
    if (a.findings.some(f => f.id === 'hidden')) r.push('Turn off browser autofill for this site so invisible fields can’t be filled without you noticing.');
    if (F('consent')) r.push('Untick any pre-selected marketing or data-sharing boxes before submitting.');
    if (!r.length) r.push(a.level === 'LOW' ? 'No significant concerns found. It’s still worth confirming you are on the site you meant to visit.' : 'Review the flagged items before submitting.');
    return r.slice(0, 6);
  }
  function summarize(a) {
    const n = a.stats.visibleFields;
    let s = a.purpose.id === 'unknown' ? 'The purpose of this form is unclear.' : `This looks like a ${a.purpose.label.toLowerCase()} form${a.purpose.confidence === 'low' ? ' (low confidence)' : ''}.`;
    s += ` It shows ${n} field${n === 1 ? '' : 's'}`;
    const un = a.fields.filter(f => !f.hidden && f.relevance === 'unexpected').map(f => f.categoryLabel);
    s += un.length ? `, including ${listJoin([...new Set(un)])}, which ${un.length === 1 ? 'is' : 'are'} not normally needed for this purpose.` : '.';
    if (a.destination.kind === 'cross-site') s += ` Entries would be sent to ${a.destination.host}.`;
    if (a.stats.concealedFields) s += ` ${a.stats.concealedFields} field(s) are concealed from view.`;
    s += ({ LOW: ' No significant risk indicators were found.', MEDIUM: ' A few indicators are worth a look.', HIGH: ' Several risk indicators suggest caution.', CRITICAL: ' Serious risk indicators were found; treat this form with great caution.' })[a.level];
    return s;
  }

  // ----------------------------------------------------------- page summary
  function analyzePage(forms, page) {
    const as = forms;
    const top = as.slice().sort((a, b) => b.score - a.score)[0];
    const score = top ? top.score : 0;
    const level = top ? top.level : 'LOW';
    const findings = [].concat(...as.map(a => a.findings.map(f => Object.assign({ formIndex: a.index }, f)))).filter(f => f.severity !== 'info' && f.points >= 5).sort((x, y) => y.points - x.points);
    const recs = [...new Set([].concat(...as.slice().sort((a, b) => b.score - a.score).map(a => a.recommendations)))].slice(0, 5);
    const sum = k => as.reduce((s, a) => s + a.stats[k], 0);
    return {
      score, level, forms: as.length, fields: sum('fields'), sensitiveFields: sum('sensitiveFields'), suspiciousFields: sum('suspiciousFields'), hiddenFields: sum('hiddenFields'),
      topFindings: findings.slice(0, 4).map(f => ({ title: f.title, detail: f.detail, severity: f.severity, points: f.points, source: f.source })),
      recommendations: as.length ? recs : ['No forms detected in the main page.'],
      status: !as.length ? 'Insufficient scan coverage' : ({ LOW: 'Low observed risk', MEDIUM: 'Moderate observed risk', HIGH: 'High observed risk', CRITICAL: 'Critical risk indicators detected' })[level],
      disclaimer: 'Scores summarize observed form characteristics using heuristics. They are not proof of safety or a verified probability of malicious activity.'
    };
  }

  // -------------------------------------------------------------- AI hand-off
  const clip = (s, n) => String(s || '').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b(?:\d[ -]?){6,19}\b|\b(?:sk-|gsk_)[\w-]{12,}/gi, '[redacted]').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  /** Metadata only. No entered values ever exist in `meta`, and nothing beyond the hostname leaves the page. */
  function buildAIPayload(a, meta, page) {
    return {
      host: clip(page.host, 255), page_title: clip(page.title, 160), purpose_guess: a.purpose.id,
      headings: (page.headings || []).slice(0, 4).map(h => clip(h, 160)), submit_labels: (a.submitLabels || []).slice(0, 3).map(h => clip(h, 60)),
      destination: { scheme: clip(a.destination.scheme, 12), host: clip(a.destination.host, 255), kind: a.destination.kind, flags: a.destination.flags.slice(0, 8) },
      fields: a.fields.slice(0, 60).map(f => ({ ref: f.ref, category: f.category, type: clip(f.type || 'text', 30), label: clip(f.label, 120), name: clip(f.name, 80), placeholder: clip(f.placeholder, 80), autocomplete: clip(f.autocomplete, 60), hidden: !!f.hidden, hidden_kind: f.hidden ? f.hiddenKind : null, required: !!f.required })),
      consents: a.consents.slice(0, 10).map(c => ({ text: clip(c.text, 300), preselected: c.preselected, kind: c.kind }))
    };
  }
  /** AI may only ADD risk (capped) and attach explanations; it can never lower a score or remove a critical flag. */
  function mergeAI(rulesAnalysis, ai) {
    const a = JSON.parse(JSON.stringify(rulesAnalysis));
    a.ai = { status: 'ready', provider: 'rules', summary: '' };
    if (!ai || typeof ai !== 'object') return a;
    const t = (s, n) => clip(s, n);
    a.ai = { status: ai.ai_available ? 'ready' : 'fallback', provider: t(ai.provider, 30), model: ai.model ? t(ai.model, 60) : null, summary: t(ai.summary, 600), notes: (ai.findings || []).slice(0, 5).map(f => ({ title: t(f.title, 100), detail: t(f.detail, 300) })) };
    const byRef = new Map(a.fields.map(f => [f.ref, f]));
    let extra = 0;
    for (const r of (ai.fields || []).slice(0, 80)) {
      const f = byRef.get(r.ref); if (!f) continue;
      const rel = ['expected', 'optional', 'unnecessary', 'suspicious'].includes(r.relevance) ? r.relevance : null;
      if (!rel) continue;
      f.aiRelevance = rel; f.aiReason = t(r.reason, 300);
      const pts = Math.max(0, Math.min(20, Math.round(Number(r.risk_points) || 0)));
      if (ai.ai_available && pts > 0 && ['unnecessary', 'suspicious'].includes(rel) && f.relevance !== 'unexpected' && !f.hidden) { extra += pts; a.findings.push({ id: 'ai:' + f.ref, title: `AI: ${f.label || f.categoryLabel} may be unnecessary`, detail: f.aiReason, points: pts, severity: sevFor(pts), source: 'ai', fieldRefs: [f.ref] }); f.risk = Math.min(100, f.risk + pts); f.level = levelFor(f.risk); f.suspicious = f.suspicious || f.risk >= 30; }
    }
    for (const n of (ai.findings || []).slice(0, 3)) {
      const pts = Math.max(0, Math.min(10, Math.round(Number(n.risk_points) || 0)));
      if (ai.ai_available && pts > 0) { extra += pts; a.findings.push({ id: 'ai-note:' + a.findings.length, title: 'AI: ' + t(n.title, 100), detail: t(n.detail, 300), points: pts, severity: sevFor(pts), source: 'ai', fieldRefs: [] }); }
    }
    extra = Math.min(extra, 25);
    a.aiPoints = extra;
    a.score = Math.max(a.rulesScore, Math.min(100, a.rulesScore + extra));
    if (a.criticalFlags.length) a.score = Math.max(a.score, 80);
    a.level = levelFor(a.score);
    a.findings.sort((x, y) => y.points - x.points);
    a.summary = summarize(a);
    return a;
  }

  return { CATS, PURPOSES, CRED, FACTOR, levelFor, classifyField, decorateField, relevanceFor, analyzeDestination, registrable, inferPurpose, analyzeConsents, analyzeForm, analyzePage, buildAIPayload, mergeAI, norm };
});
