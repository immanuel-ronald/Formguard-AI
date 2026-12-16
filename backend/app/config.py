import os
from dataclasses import dataclass


def _b(name: str, default: str) -> bool:
    return os.getenv(name, default).strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    api_key: str
    base_url: str
    model: str
    token: str
    cors_origins: tuple
    cache_enabled: bool
    cache_db: str
    rate_limit: int
    max_body: int = 64_000

    @property
    def llm_enabled(self) -> bool:
        return bool(self.api_key)


def load_settings() -> Settings:
    token = os.getenv("FORMGUARD_API_TOKEN", "").strip()
    if os.getenv("FORMGUARD_ENV") == "production" and not token:
        raise ValueError("Production requires FORMGUARD_API_TOKEN behind an authenticated gateway")
    return Settings(
        api_key=os.getenv("OPENAI_API_KEY", "").strip(),
        base_url=os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/"),
        model=os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
        token=token,
        cors_origins=tuple(o.strip() for o in os.getenv("FORMGUARD_CORS_ORIGINS", "").split(",") if o.strip()),
        cache_enabled=_b("FORMGUARD_CACHE", "1"),
        cache_db=os.getenv("FORMGUARD_CACHE_DB", "formguard_cache.db"),
        rate_limit=int(os.getenv("FORMGUARD_RATE_LIMIT_PER_MIN", "60")),
    )
