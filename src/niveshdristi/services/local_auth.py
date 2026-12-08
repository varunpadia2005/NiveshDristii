"""Read-only verification for the local Next.js dashboard session cookie."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from http.cookies import SimpleCookie
from pathlib import Path

from niveshdristi.services.personal_holdings import user_data_dir

_AUTH_FILE = "auth.json"
_SESSION_FILE = "session.secret"
_IDLE_TIMEOUT_MS = 15 * 60 * 1000
_ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000


def _cookie_value(header: str | None) -> str | None:
    if not header:
        return None
    parsed = SimpleCookie()
    try:
        parsed.load(header)
    except Exception:
        return None
    morsel = parsed.get("nd_session")
    return morsel.value if morsel else None


def _decode_part(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def dashboard_session_allowed(
    cookie_header: str | None,
    *,
    user_dir: Path | None = None,
    now_ms: int | None = None,
) -> bool:
    """Allow access without setup; otherwise require a fresh signed session."""
    root = user_dir or user_data_dir()
    auth_path = root / _AUTH_FILE
    if not auth_path.is_file():
        return True
    try:
        secret = (root / _SESSION_FILE).read_bytes()
    except OSError:
        return False
    if len(secret) != 32:
        return False
    cookie = _cookie_value(cookie_header)
    if not cookie or len(cookie) > 2048:
        return False
    parts = cookie.split(".")
    if len(parts) != 2:
        return False
    encoded, supplied = parts
    expected = hmac.new(secret, encoded.encode("ascii"), hashlib.sha256).digest()
    try:
        if not hmac.compare_digest(expected, _decode_part(supplied)):
            return False
        payload = json.loads(_decode_part(encoded))
    except (ValueError, UnicodeError, json.JSONDecodeError):
        return False
    if not isinstance(payload, dict):
        return False
    issued, last, expires, session_id = (
        payload.get("iat"), payload.get("last"), payload.get("exp"), payload.get("sid")
    )
    if (isinstance(issued, bool) or not isinstance(issued, (int, float)) or
            isinstance(last, bool) or not isinstance(last, (int, float)) or
            isinstance(expires, bool) or not isinstance(expires, (int, float)) or
            not isinstance(session_id, str) or not session_id):
        return False
    now = int(time.time() * 1000) if now_ms is None else now_ms
    return (
        issued <= now + 60_000
        and last <= now + 60_000
        and issued <= last
        and now - last <= _IDLE_TIMEOUT_MS
        and now < expires
        and expires - issued <= _ABSOLUTE_LIFETIME_MS
    )
