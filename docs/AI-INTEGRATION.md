# FormGuard integration and verification

## Diagnosis

The supplied base URL was `http://127.0.0.1:8000/`. A host-side probe found MindTwin API on that port. Its root, health and OpenAPI endpoints returned 200. Its schema had no FormGuard analysis route, and a controlled POST to /analyze returned 404. Starting FormGuard there failed with Windows address-in-use error 10048. The original extension correctly removed a trailing slash. The original backend already exposed /analyze and wrapped upstream errors in a 200 fallback response.

The development build now uses `http://127.0.0.1:8765`. Stored legacy loopback defaults without a token migrate to the build default. Private endpoints ending in /analyze or /health normalize to a base path. A public service identity check precedes transmission of metadata or backend credentials.

## Request path

1. The content script analyzes fields locally, including form purpose, consent, destination and critical rules. External processing requires enabling AI. The extension constructs a bounded metadata allowlist, redacts common email, numeric identifier and key patterns, and excludes entered values.
2. The service worker checks host permission and calls GET /health. It requires service=formguard and status=ok. The ai_available field on this endpoint indicates configured credentials. The settings connection button also calls GET /connection with the optional X-FormGuard-Token.
3. The worker sends POST /analyze with Content-Type application/json, optional X-FormGuard-Token, omitted cookies and redirects disabled. The JSON envelope has a single form member with host, page_title, purpose_guess, headings, submit_labels, destination, fields and consents. The provider key never enters the extension.
4. FastAPI validates and sanitizes the request. It applies body-size and rate limits. The provider call is POST to OPENAI_BASE_URL/chat/completions with Authorization Bearer and OPENAI_MODEL. A system message separates instructions from untrusted page metadata. The backend requests JSON, validates field verdicts and points, and filters invalid field references.
5. Successful model output can add risk. Deterministic critical findings retain their floor. Provider failures carry a machine-readable failure_code and ai_available=false. The health check does not consume a completion or establish that billing permits one.

## Windows startup and installation

Run from the repository root in PowerShell. Python 3.10+ is required. The local backend has already been started during verification. Run these commands for a fresh installation or after stopping an existing FormGuard process.

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
```

Set OPENAI_API_KEY in backend/.env. The verified configuration uses OPENAI_BASE_URL=https://api.openai.com/v1 and OPENAI_MODEL=gpt-4o-mini. For a different OpenAI-compatible provider, set all three variables to that provider's values. FORMGUARD_API_TOKEN is optional for private loopback use. FORMGUARD_RATE_LIMIT_PER_MIN defaults to 60. FORMGUARD_CACHE=0 disables result caching for a fresh verification. The environment file is ignored by Git.

```powershell
Set-Location backend
.venv/Scripts/python.exe -m uvicorn app.main:app --env-file .env --host 127.0.0.1 --port 8765 --no-access-log
```

In another PowerShell window at the repository root:

```powershell
python scripts/build_extension.py development
```

Open chrome://extensions, enable Developer mode, select Load unpacked, and choose dist/development. For an existing unpacked installation pointing at extension/, use Reload and refresh the form tab. Open Detailed analysis → Settings → Test connection. Enable AI contextual analysis to consent to external processing. Developer mode installation requires a Chrome UI action.

## Verification evidence

On December 16, 2026, the authenticated provider model lookup returned HTTP 200 for gpt-4o-mini. A fresh completion request returned HTTP 429 with provider code credit_balance_exhausted. The initial default Python trust bundle could not verify the local network's issuer. The backend now verifies certificates through the native system trust store. A successful model lookup and a successful HTTP response from the fallback are distinct from a generated analysis. No successful model completion was observed with this account.

The controlled academic fixture was evaluated against the repository HEAD and the updated extractor and engine at a Google Forms URL:

| Observation | Previous | Updated |
|---|---|---|
| Purpose | Unclear | Academic assignment, high confidence |
| Compound field | Name | Academic identifier + Name, expected |
| First hidden label | SubmitClear formNever submit passwords through Google Forms. | Empty, shown using its field name |
| Hidden fields in overview / detail | 9 / 8 | 9 / 9 |
| Local score | 1, LOW | 7, LOW |

The update recognizes the academic identifier, which increases the heuristic score even though the field fits the purpose. A hosting-platform match supplies context only. Creator identity is unverified.

## Automated results

All 49 JavaScript tests, 20 backend tests and 7 Chromium tests passed. The browser loaded the unpacked extension, submitted the legitimate newsletter, exercised all three warning decisions on the Aadhaar newsletter, and checked the academic dashboard against the live local service.

## Repeatable checks

```powershell
npm.cmd ci
npm.cmd test
Push-Location backend
.venv/Scripts/python.exe -m pytest -q
Pop-Location
npx.cmd playwright install chromium
$env:FORMGUARD_BROWSER_INTEGRATION='1'
npm.cmd run test:e2e
```

Run pytest from the backend directory if invoking it separately: `Set-Location backend`, then `.venv/Scripts/python.exe -m pytest -q`. The optional browser integration case needs the development backend running. Its assertion checks that a real backend outcome is accurately displayed, including a fallback. It does not certify successful generation. To verify generation with a funded account, disable caching, restart FormGuard, and rescan the academic fixture with AI enabled. Require ai_available=true, provider=llm, a model name and a nonempty validated explanation.

## Files and responsibilities

- extension/background.js, extension/content.js, extension/lib/settings.js, extension/manifest.json — service identity, request contract, timeout, permissions, caching and status.
- extension/lib/engine.js, extension/lib/extractor.js — purpose, compound fields, platform matching, label boundaries, custom controls, privacy and hidden-field accounting.
- extension/details.js, extension/popup.js — service controls, general and advanced settings, warnings and coverage.
- backend/app/ai.py, config.py, fallback.py, main.py, models.py, sanitize.py and backend/requirements.txt — provider transport, authentication, contextual analysis, failure categories, validation and redaction.
- scripts/build_extension.py, .gitignore — environment-specific extension builds and private local configuration.
- testsite/assignment.html, tests/js/context.test.js, backend/tests/test_api.py, tests/e2e/extension.spec.js — academic example and service/browser regressions. The existing warning and mutation tests remain in place.
- README.md, backend/README.md and docs — startup instructions and implementation evidence.

## Deployment and limits

For a production build, configure a real HTTPS FormGuard deployment in FORMGUARD_BACKEND_URL, then run `python scripts/build_extension.py production`. Omitting that variable produces a local-analysis build that indicates deployment is required. The packager copies extension assets only. It does not distribute server secrets.

Run the backend behind TLS and an authenticated gateway. Set FORMGUARD_ENV=production and a server-side FORMGUARD_API_TOKEN. A public multi-user release requires a user/session authentication flow and a gateway that attaches the private service credential server-side, per-user quotas, provider budget controls and appropriate retention policy. A shared public extension token is unsuitable. The current built-in token setting supports private developer deployments. The in-process limiter is per client address per worker and does not implement distributed quotas.

Coverage is limited to the main document and supported native/ARIA controls. Closed shadow roots, embedded frame interiors, direct script submissions and custom JavaScript-only destinations can escape assessment. Metadata redaction is pattern based. Arbitrary names and unusual identifiers embedded in descriptive prose can survive, which is why external processing requires opt-in. A heuristic purpose or score is not proof of creator identity or a calibrated probability. Provider-funded end-to-end generation remains pending.
