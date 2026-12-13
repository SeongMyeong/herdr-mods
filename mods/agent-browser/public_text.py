"""Format bounded public text for the sidebar without rendering tool payloads."""
import re


_ESCAPE = re.compile(r"\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~])")
_PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)", re.S)
_SECRET = re.compile(
    r"\bBearer\s+[\w.+/=-]+|\b(?:sk-[a-z\d_-]{8,}|gh[pousr]_[a-z\d_]{10,}|github_pat_[\w]+"
    r"|AKIA[A-Z\d]{16}|xox[baprs]-[\w-]+|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)"
    r"|\b[\w.-]*(?:api[_-]?key|access[_-]?key|secret|password|token)\b[\"']?\s*[:=]\s*"
    r"(?:\"[^\"\n]*\"|'[^'\n]*'|[^\s,;}]+)", re.I)


def display(value, limit=500):
    if not isinstance(value, str):
        return ""
    cleaned = _ESCAPE.sub("", value)
    cleaned = _SECRET.sub("[숨김]", _PRIVATE_KEY.sub("[숨김]", cleaned))
    cleaned = re.sub(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]", " ", cleaned)
    cleaned = " ".join(cleaned.split())
    return cleaned if len(cleaned) <= limit else cleaned[:limit - 1] + "…"
