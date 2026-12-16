"""Rule-based contextual explanations used when no LLM is configured/reachable.
It explains; it does NOT add risk points (the extension's rule engine already scored the form)."""
from typing import List
from .models import AIFinding, FieldVerdict, FormMeta

PURPOSES = {
    "assignment": ("course assignment", {"name", "academic_id", "free_text"}, {"email"}),
    "student": ("student registration", {"name", "academic_id", "email"}, {"phone"}),
    "job": ("job application", {"name", "email", "phone"}, {"address", "free_text"}),
    "event": ("event registration", {"name", "email"}, {"phone"}),
    "login": ("sign-in", {"username", "email", "password", "otp"}, {"phone"}),
    "signup": ("account registration", {"name", "email", "password", "username", "phone"}, {"dob", "address", "demographic", "otp", "free_text"}),
    "newsletter": ("newsletter subscription", {"email"}, {"name", "free_text"}),
    "contact": ("contact enquiry", {"name", "email", "phone", "free_text"}, {"address", "username"}),
    "checkout": ("checkout", {"name", "email", "phone", "address", "card_number", "card_cvv", "card_expiry", "otp", "free_text"}, {"location", "username", "password"}),
    "banking": ("online banking", {"username", "password", "otp", "bank_account", "card_number", "card_cvv", "card_expiry", "email", "phone", "name"}, {"pan", "dob", "address", "aadhaar", "gov_id", "financial"}),
    "government": ("government service", {"name", "email", "phone", "address", "dob", "aadhaar", "pan", "gov_id", "otp", "password", "username", "demographic"}, {"bank_account", "financial", "free_text", "location", "health"}),
    "healthcare": ("healthcare appointment", {"name", "email", "phone", "dob", "health", "address", "demographic"}, {"gov_id", "aadhaar", "free_text"}),
    "survey": ("survey", {"free_text", "email", "name"}, {"demographic", "dob"}),
    "search": ("search", {"other", "free_text"}, set()),
    "unknown": ("unclear-purpose form", {"name", "email", "username", "password", "phone", "free_text", "other"}, {"address", "dob", "demographic", "otp", "location"}),
}
MISUSE = {
    "aadhaar": "a permanent national ID that enables identity fraud", "pan": "a tax ID that enables financial identity fraud", "gov_id": "an ID number that enables identity theft",
    "card_number": "can be used for fraudulent payments", "card_cvv": "lets someone authorise card payments", "bank_account": "can be used for unauthorised debits",
    "otp": "can approve logins or payments in your name", "password": "could allow account takeover", "health": "highly personal data", "dob": "helps identity thieves",
    "financial": "financial profiling", "phone": "spam or SIM-swap attempts", "address": "reveals where you live", "location": "reveals where you are",
}


def analyze(form: FormMeta) -> tuple:
    label, expected, plausible = PURPOSES.get(form.purpose_guess, PURPOSES["unknown"])
    fields: List[FieldVerdict] = []
    odd: List[str] = []
    for f in form.fields:
        if f.hidden and f.hidden_kind == "collapsed":
            continue
        if f.category in expected:
            rel, why = "expected", f"{f.category.replace('_', ' ').title()} is normal for a {label}."
        elif f.category in plausible:
            rel, why = "optional", f"{f.category.replace('_', ' ').title()} is sometimes requested for a {label}; it should be optional."
        else:
            rel = "suspicious" if form.purpose_guess != "unknown" and f.category in MISUSE else "unnecessary"
            why = f"A {label} doesn't normally need {f.category.replace('_', ' ')}" + (f" — it is {MISUSE[f.category]}." if f.category in MISUSE else ".")
            odd.append(f.category.replace("_", " "))
        fields.append(FieldVerdict(ref=f.ref, relevance=rel, reason=why, risk_points=0))
    findings: List[AIFinding] = []
    if form.destination.kind == "cross-site":
        findings.append(AIFinding(title="Data leaves this website", detail=f"Entries are sent to {form.destination.host}, which is not the site you are on.", risk_points=0))
    summary = f"This appears to be a {label}. " + (f"It also asks for {', '.join(sorted(set(odd)))}, which isn't normally needed." if odd else "The requested information matches that purpose.")
    return summary, fields, findings
