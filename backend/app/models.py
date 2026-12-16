"""Strict request/response schemas. `extra="forbid"` means a payload that tries to smuggle in entered
values (e.g. a `value` key) is rejected with HTTP 422 instead of being silently accepted."""
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

Category = Literal["password", "otp", "aadhaar", "pan", "gov_id", "card_number", "card_cvv", "card_expiry", "bank_account",
                   "financial", "health", "dob", "address", "location", "phone", "demographic", "email", "name", "username",
                   "free_text", "academic_id", "other"]
Purpose = Literal["login", "signup", "newsletter", "contact", "checkout", "banking", "government", "healthcare", "survey", "search", "assignment", "student", "job", "event", "unknown"]
HiddenKind = Literal["type", "concealed", "collapsed"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class FieldMeta(Strict):
    ref: int = Field(ge=0, le=500)
    category: Category
    type: str = Field(default="text", max_length=30)
    label: str = Field(default="", max_length=120)
    name: str = Field(default="", max_length=80)
    placeholder: str = Field(default="", max_length=80)
    autocomplete: str = Field(default="", max_length=60)
    hidden: bool = False
    hidden_kind: Optional[HiddenKind] = None
    required: bool = False


class ConsentMeta(Strict):
    text: str = Field(default="", max_length=300)
    preselected: bool = False
    kind: str = Field(default="other", max_length=20)


class DestinationMeta(Strict):
    scheme: str = Field(default="", max_length=12)
    host: str = Field(default="", max_length=255)
    kind: str = Field(default="", max_length=20)
    flags: List[str] = Field(default_factory=list, max_length=12)


class FormMeta(Strict):
    host: str = Field(max_length=255)
    page_title: str = Field(default="", max_length=160)
    purpose_guess: Purpose = "unknown"
    headings: List[str] = Field(default_factory=list, max_length=6)
    submit_labels: List[str] = Field(default_factory=list, max_length=6)
    destination: DestinationMeta = Field(default_factory=DestinationMeta)
    fields: List[FieldMeta] = Field(default_factory=list, max_length=80)
    consents: List[ConsentMeta] = Field(default_factory=list, max_length=20)


class AnalyzeRequest(Strict):
    form: FormMeta


Relevance = Literal["expected", "optional", "unnecessary", "suspicious"]


class FieldVerdict(Strict):
    ref: int
    relevance: Relevance
    reason: str = Field(max_length=300)
    risk_points: int = Field(default=0, ge=0, le=20)


class AIFinding(Strict):
    title: str = Field(max_length=100)
    detail: str = Field(max_length=300)
    risk_points: int = Field(default=0, ge=0, le=10)


class LLMOutput(BaseModel):
    """What we accept back from a model. Anything outside this shape is discarded."""
    model_config = ConfigDict(extra="ignore")
    summary: str = Field(min_length=1, max_length=600)
    fields: List[FieldVerdict] = Field(default_factory=list, max_length=80)
    findings: List[AIFinding] = Field(default_factory=list, max_length=5)


class AnalyzeResponse(Strict):
    status: Literal["ok"] = "ok"
    ai_available: bool
    provider: Literal["llm", "rules-fallback"]
    model: Optional[str] = None
    summary: str
    fields: List[FieldVerdict]
    findings: List[AIFinding]
    failure_code: Optional[str] = None
    degraded_reason: Optional[str] = None
    disclaimer: str = "Contextual risk indicators only; not proof that a website is safe or malicious."
