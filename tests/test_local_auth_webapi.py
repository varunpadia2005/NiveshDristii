"""Direct-handler checks for the optional local dashboard session guard."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import time
from email.message import Message
from pathlib import Path
from typing import Any

from niveshdristi.services.local_auth import dashboard_session_allowed


def _encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _cookie(secret: bytes, *, expired: bool = False) -> str:
    now = int(time.time() * 1000)
    last = now - 900_001 if expired else now
    issued = last - (10_000 if expired else 0)
    payload = {"iat": issued, "last": last, "exp": issued + 43_200_000, "sid": "offline-test"}
    encoded = _encode(json.dumps(payload, separators=(",", ":")).encode())
    signature = _encode(hmac.new(secret, encoded.encode(), hashlib.sha256).digest())
    return f"{encoded}.{signature}"


def _request(monkeypatch, user_dir: Path, cookie: str | None):
    import niveshdristi.webapi.server as server_module

    monkeypatch.setenv("NDR_USER_DATA_DIR", str(user_dir))
    monkeypatch.setattr(
        server_module, "call_service", lambda *args, **kwargs: {"private": "fixture"}
    )

    class FakeHandler(server_module.Handler):
        def __init__(self):
            self.headers = Message()
            self.headers["Host"] = "127.0.0.1:8000"
            if cookie:
                self.headers["Cookie"] = f"nd_session={cookie}"
            self.path = "/api/portfolio/dashboard"
            self.client_address = ("127.0.0.1", 12345)
            self.wfile = io.BytesIO()
            self.captured: dict[str, Any] = {"headers": {}}
            self.loopback_only = True
            self.fund_base = ""

        def send_response(self, code: int, message: str | None = None) -> None:
            self.captured["status"] = code

        def send_header(self, keyword: str, value: str) -> None:
            self.captured["headers"][keyword] = value

        def end_headers(self) -> None:
            return

        def address_string(self) -> str:
            return "127.0.0.1"

    handler = FakeHandler()
    handler.do_GET()
    return handler.captured


def test_dashboard_cookie_validity_expiry_tamper_and_missing_secret(tmp_path):
    user = tmp_path / "user"
    user.mkdir()
    (user / "auth.json").write_text("{}", encoding="utf-8")
    secret = b"x" * 32
    (user / "session.secret").write_bytes(secret)
    valid = _cookie(secret)
    expired = _cookie(secret, expired=True)
    assert dashboard_session_allowed(f"nd_session={valid}", user_dir=user)
    assert not dashboard_session_allowed(f"nd_session={expired}", user_dir=user)
    left, right = valid.rsplit(".", 1)
    tampered = f"{left}.{right[:-1]}{'A' if right[-1] != 'A' else 'B'}"
    assert not dashboard_session_allowed(f"nd_session={tampered}", user_dir=user)
    assert not dashboard_session_allowed(None, user_dir=user)
    (user / "session.secret").unlink()
    assert not dashboard_session_allowed(f"nd_session={valid}", user_dir=user)


def test_webapi_dashboard_handler_requires_valid_local_cookie(monkeypatch, tmp_path):
    user = tmp_path / "user"
    user.mkdir()
    (user / "auth.json").write_text("{}", encoding="utf-8")
    secret = b"y" * 32
    (user / "session.secret").write_bytes(secret)
    valid = _cookie(secret)
    expired = _cookie(secret, expired=True)
    assert _request(monkeypatch, user, valid)["status"] == 200
    assert _request(monkeypatch, user, None)["status"] == 401
    assert _request(monkeypatch, user, expired)["status"] == 401
    (user / "session.secret").unlink()
    assert _request(monkeypatch, user, valid)["status"] == 401
