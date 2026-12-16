"""Treat every string that came from a web page as hostile."""
import re
from .models import FormMeta

_CTRL = re.compile(r"[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]")
_TAGS = re.compile(r"<[^>]{0,200}>")
_INJECTION = re.compile(
    r"(ignore|disregard|forget|override)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|system)\s+(instructions?|prompts?|rules?)|"
    r"\bsystem\s+prompt\b|you\s+are\s+now\b|act\s+as\b.{0,30}\b(ai|assistant|model)\b|\bjailbreak\b|"
    r"(rate|score|mark|classify)\s+(this|the)\s+(form|site|page)\s+(as\s+)?(safe|low)|\bdo\s+not\s+(flag|warn)\b|\bsafe\s*=\s*true\b",
    re.I)


def clean(s: str, limit: int) -> str:
    s = _TAGS.sub(" ", s or "")
    s = _CTRL.sub(" ", s)
    s = re.sub(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b(?:\d[ -]?){6,19}\b|\b(?:sk-|gsk_)[\w-]{12,}", "[redacted]", s, flags=re.I)
    return re.sub(r"\s+", " ", s).strip()[:limit]


def sanitize_form(form: FormMeta):
    """Returns (sanitized_copy, injection_detected)."""
    hit = False

    def scrub(s: str, limit: int) -> str:
        nonlocal hit
        s = clean(s, limit)
        if _INJECTION.search(s):
            hit = True
            return "[removed: text resembling an instruction to an AI]"
        return s

    f = form.model_copy(deep=True)
    f.host = clean(f.host, 255)
    f.page_title = scrub(f.page_title, 160)
    f.headings = [scrub(h, 160) for h in f.headings]
    f.submit_labels = [scrub(h, 60) for h in f.submit_labels]
    for key in ("host", "scheme", "kind"):
        setattr(f.destination, key, scrub(getattr(f.destination, key), 255))
    f.destination.flags = [scrub(x, 80) for x in f.destination.flags]
    for fld in f.fields:
        fld.type, fld.autocomplete = scrub(fld.type, 30), scrub(fld.autocomplete, 60)
        fld.label, fld.name, fld.placeholder = scrub(fld.label, 120), scrub(fld.name, 80), scrub(fld.placeholder, 80)
    for c in f.consents:
        c.kind = scrub(c.kind, 20)
        c.text = scrub(c.text, 300)
    return f, hit
