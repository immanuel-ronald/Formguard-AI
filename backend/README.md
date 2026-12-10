# FormGuard AI backend
```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export OPENAI_API_KEY=sk-...   # optional – without it the rule-based fallback answers
uvicorn app.main:app --port 8000
```
`GET /health` · `POST /analyze` (metadata only; unknown keys such as `value` are rejected with 422) · docs at `/docs`.
