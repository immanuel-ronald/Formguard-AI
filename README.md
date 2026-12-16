# FormGuard AI

Privacy-first Chrome (Manifest V3) extension that scans online forms in real time, explains what a site is asking for, scores the risk, and pauses risky submissions until **you** decide.

* Deterministic rule engine is the baseline; AI (optional) can only **add** risk and explanations.
* Never reads what you type. No entered values are stored or transmitted.
* Works with no backend and no API key (rule-only mode, clearly labelled).

## Quick start (3 minutes)

```bash
# 1. Test site (legit + deliberately suspicious forms; nothing is ever sent anywhere)
npm install
npm run serve:testsite            # http://localhost:8080

# 2. Load the extension
#    chrome://extensions → Developer mode → Load unpacked → select the  extension/  folder

# 3. (Optional) AI backend
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export OPENAI_API_KEY=sk-...      # optional; without it the backend answers with rule-based explanations
uvicorn app.main:app --port 8765
#    then: popup → toggle "AI contextual analysis" (localhost:8765 is pre-authorised)
```
Open http://localhost:8080 and walk through the scenarios (see `docs/DEMO.md`).

## Tests
| Suite | Command | What it covers |
|---|---|---|
| Vitest | `npm test` | 12 test-site scenarios, classification, privacy (no values leak), AI-can't-lower-risk, URL analysis, content script (submit interception, MutationObserver) |
| Pytest | `cd backend && python3 -m pytest` | schema rejects values, token auth, rate limit, prompt-injection scrubbing, LLM validation, fallback, cache |
| Playwright | `npx playwright install chromium && npm run test:e2e` | loads the unpacked extension in real Chromium against the test site |

## Layout
```
extension/  manifest.json · background.js · content.js · popup.* · details.* · lib/{engine,extractor,settings}.js
backend/    FastAPI + Pydantic (app/) · pytest (tests/)
testsite/   12 controlled scenarios      tests/  vitest + playwright      docs/  ARCHITECTURE.md · DEMO.md
```

## Known limitations
* Plain JS (no build step) instead of React/TS/Tailwind/Recharts, so it loads instantly; UI is vanilla DOM + CSS.
* Top frame only (`all_frames:false`); forms inside iframes and closed shadow roots aren't scanned.
* Interception covers `submit` events (incl. Enter, `requestSubmit`). `form.submit()` called by page script, and click-handler-only SPAs, can't be intercepted.
* Purpose inference is heuristic; a prize form with card fields can be read as "checkout" (it is still caught by destination rules).
* Scores are indicators, not verdicts.

Windows setup, service diagnostics, provider verification and production packaging are documented in the [AI integration report](docs/AI-INTEGRATION.md).
