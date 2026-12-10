# Architecture

```
 page DOM ──► extractor.js ──► metadata (no values) ──► engine.js ──► analysis ──► content.js UI
                                                          │                │          (highlights, badge, warning)
                                                          │                └─► background.js ─► storage.session ─► popup / details
                                          (opt-in)  buildAIPayload ─► background.js ─► FastAPI /analyze ─► LLM | fallback
                                                          ▲                                                    │
                                                          └────────── mergeAI (add-only, capped) ◄─────────────┘
```

| Component | File | Responsibility |
|---|---|---|
| Content script | `content.js` | scan, MutationObserver (600 ms debounce), highlights, shadow-DOM badge + warning dialog, submit interception (capture phase) |
| Extractor | `lib/extractor.js` | structure only: labels, names, types, autocomplete, hidden kind, consent text, destination. Never `.value` |
| Rule engine | `lib/engine.js` | field classification, purpose inference, destination/phishing/consent/hidden analysis, points-based score |
| Risk engine | `engine.js` `analyzeForm` / `mergeAI` | `score = min(100, Σ finding points)`; critical rules floor at 80; AI adds ≤25 and never lowers |
| Service worker | `background.js` | badge, per-tab state (`storage.session`), optional history, backend calls; only accepts messages from its own extension |
| Backend | `backend/app` | strict Pydantic schema, sanitising, LLM call with JSON validation, rule fallback, SQLite cache, token/rate/size limits |
| UI | `popup.*`, `details.*` | dashboard and full analysis |

## Scoring
Per-field points = sensitivity × relevance factor (expected 0.08, optional 0.25, unclear-purpose 0.35, unexpected 0.7). Added findings: hidden/concealed inputs (≤35), HTTP (35), suspicious destination (30), cross-site (20), brand mismatch (25), consent tricks (≤30), etc. Every point is listed in the UI ("Why this score").
Levels: LOW 0–29 · MEDIUM 30–59 · HIGH 60–79 · CRITICAL 80–100. Warning dialog at HIGH+ (configurable) or any critical rule.
Critical rules: suspicious destination + highly sensitive field · credentials/sensitive data over HTTP · brand impersonation + credentials + (cross-site | urgency | HTTP | look-alike host).

## Threat model / security controls
* **Untrusted page text**: rendered only via `textContent`; dialog lives in a closed shadow root; extension pages use CSP `script-src 'self'`.
* **Prompt injection**: backend strips markup/control chars, replaces instruction-like text, flags it as a finding, wraps metadata as untrusted data, validates model output against a closed schema, drops unknown field refs, clamps points. Model output can only add bounded risk.
* **Privacy**: no values read; backend rejects unknown keys (e.g. `value`) with 422; AI off by default; only hostname + labels leave the page; URL queries are stripped; history stores hostname/score only and is opt-in.
* **Secrets**: API key lives only in backend env. Optional shared token in `X-FormGuard-Token`.
* **Permissions**: `storage` + content scripts on http(s) (required for auto-detection). Backend host access: loopback pre-granted, others requested at runtime (`optional_host_permissions`); non-loopback must be https.
* **Fail-open UI**: any extension error leaves the page's form working.
