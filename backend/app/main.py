import hmac, re, time
import httpx
from collections import defaultdict, deque
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import ai, fallback
from .cache import Cache
from .config import Settings, load_settings
from .models import AIFinding, AnalyzeRequest, AnalyzeResponse
from .sanitize import sanitize_form


def create_app(cfg: Optional[Settings] = None, llm_call=None) -> FastAPI:
    cfg = cfg or load_settings()
    app = FastAPI(title="FormGuard AI backend", version="1.0.0", docs_url="/docs")
    cache = Cache(cfg.cache_db, cfg.cache_enabled)
    hits = defaultdict(lambda: deque())
    call = llm_call or ai.call_llm
    app.state.cfg = cfg

    app.add_middleware(CORSMiddleware, allow_origins=list(cfg.cors_origins), allow_origin_regex=r"^chrome-extension://[a-p]{32}$",
                       allow_methods=["POST", "GET"], allow_headers=["Content-Type", "X-FormGuard-Token"])

    @app.middleware("http")
    async def limits(request: Request, call_next):
        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > cfg.max_body:
            return JSONResponse({"detail": "Payload too large"}, status_code=413)
        if request.url.path == "/analyze":
            origin = request.headers.get("origin")
            if origin and origin not in cfg.cors_origins and not re.fullmatch(r"chrome-extension://[a-p]{32}", origin):
                return JSONResponse({"detail": "Unapproved browser origin"}, status_code=403)
            if request.method == "POST" and request.headers.get("content-type", "").split(";")[0] != "application/json":
                return JSONResponse({"detail": "Expected application/json"}, status_code=415)
            if request.method == "POST" and not cl:
                return JSONResponse({"detail": "Content-Length required"}, status_code=411)
            q, now = hits[request.client.host if request.client else "?"], time.time()
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= cfg.rate_limit:
                return JSONResponse({"detail": "Rate limit exceeded"}, status_code=429)
            q.append(now)
        return await call_next(request)

    def auth(request: Request, x_formguard_token: Optional[str] = Header(default=None)):
        if not cfg.token and request.client and request.client.host not in {"localhost", "127.0.0.1", "::1", "testclient"}:
            raise HTTPException(status_code=403, detail="Remote access requires authentication")
        if cfg.token and not (x_formguard_token and hmac.compare_digest(x_formguard_token, cfg.token)):
            raise HTTPException(status_code=401, detail="Invalid or missing token")

    @app.get("/health")
    def health():
        return {"service": "formguard", "auth_required": bool(cfg.token), "status": "ok", "ai_available": cfg.llm_enabled, "model": cfg.model if cfg.llm_enabled else None}

    @app.get("/connection", dependencies=[Depends(auth)])
    def connection():
        return health()

    @app.post("/analyze", response_model=AnalyzeResponse, dependencies=[Depends(auth)])
    async def analyze(req: AnalyzeRequest):
        form, injected = sanitize_form(req.form)
        extra = []
        if injected:
            extra.append(AIFinding(title="Page text addresses AI tools", detail="The page contains wording that looks like an instruction to an AI system. It was ignored, and this is itself a warning sign.", risk_points=10))
        if cfg.llm_enabled:
            key = Cache.key([cfg.base_url, cfg.model, injected, form.model_dump()])
            hit = cache.get(key)
            if hit:
                return AnalyzeResponse(**hit)
            try:
                out = await call(form, cfg)
                resp = AnalyzeResponse(ai_available=True, provider="llm", model=cfg.model, summary=out.summary, fields=out.fields, findings=(extra + out.findings)[:5])
                cache.set(key, resp.model_dump())
                return resp
            except Exception as e:  # network error, bad JSON, schema violation → degrade safely
                reason = type(e).__name__
                code = "provider_unavailable"
                if isinstance(e, httpx.HTTPStatusError):
                    code = {401: "provider_auth", 403: "provider_auth", 404: "provider_route_or_model", 429: "rate_limited"}.get(e.response.status_code, code)
                    if e.response.status_code == 429:
                        try:
                            provider_code = e.response.json()["error"]["code"]
                        except (ValueError, KeyError, TypeError):
                            provider_code = None
                        if provider_code in {"insufficient_quota", "credit_balance_exhausted"}:
                            code = "provider_quota"
                elif isinstance(e, httpx.TimeoutException):
                    code = "provider_timeout"
                elif isinstance(e, (ValueError, TypeError, KeyError, IndexError, AttributeError)):
                    code = "invalid_provider_response"
                summary, fields, findings = fallback.analyze(form)
                return AnalyzeResponse(ai_available=False, provider="rules-fallback", summary=summary, fields=fields, findings=extra + findings, failure_code=code, degraded_reason=f"LLM call failed ({reason})")
        summary, fields, findings = fallback.analyze(form)
        return AnalyzeResponse(ai_available=False, provider="rules-fallback", summary=summary, fields=fields, findings=extra + findings, failure_code="not_configured", degraded_reason="No OPENAI_API_KEY configured")

    return app


app = create_app()
