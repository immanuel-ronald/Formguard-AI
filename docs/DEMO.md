# Demo script (≈5 min)
Start: `npm run serve:testsite`, load `extension/`, open http://localhost:8080. Pin the extension.

| # | Page | Say / do | Expect |
|---|---|---|---|
| 1 | login.html | submit | Badge LOW (~7). No dialog |
| 2 | newsletter.html | submit | LOW (~4) |
| 3 | checkout.html | open popup | LOW; card fields expected, only "routine" points |
| 4 | gov-registration.html | detailed analysis | Aadhaar/PAN expected for government purpose |
| 5 | aadhaar-newsletter.html | submit | **Dialog**, Aadhaar highlighted, "not normally needed for a newsletter". Try Review / Cancel / Submit anyway |
| 6 | bank-newsletter.html | popup | CRITICAL 100 |
| 7 | hidden-fields.html | Detailed analysis → Hidden fields | 3 concealed inputs, fingerprint fields, off-site redirect; CSRF token ignored |
| 8 | consent-tricks.html | Consent analysis | pre-ticked marketing/sharing, inverted wording, bundled consent |
| 9 | external-submit.html | submit | CRITICAL: `.xyz` destination + card fields |
| 10 | phishing.html | submit | CRITICAL: HDFC look-alike, urgency, off-site credential post |
| 11 | dynamic.html | wait 2 s, click "Add another field" | badge appears, then jumps when Aadhaar field is injected |
| 12 | insecure-http.html | submit | CRITICAL: password over HTTP |

AI: start backend → popup toggle "AI contextual analysis". Without a key the chip reads **"AI unavailable"** and rule-based results continue. With a key, AI notes appear (tagged "AI") and may add ≤25 points.
Privacy proof: type "SECRET" in any field → DevTools → extension service worker → Network: no values anywhere.
