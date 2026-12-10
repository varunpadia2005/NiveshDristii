"""Explicit, owner-documented HTTP profiles; injectable transport for offline use."""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast
from urllib.parse import quote, urlencode, urlsplit

from niveshdristi.quotes.errors import (
    AuthError,
    QuoteError,
    RateLimitedError,
    TokenExpiredError,
    UnknownSymbolError,
    UpstreamError,
)
from niveshdristi.quotes.models import Quote, validate_symbols
from niveshdristi.quotes.redaction import Redactor
from niveshdristi.quotes.service import QuoteRateLimiter

CAP = 1_048_576
FIELDS = (
    "last",
    "change",
    "change_pct",
    "open",
    "high",
    "low",
    "prev_close",
    "volume",
    "exchange_timestamp",
)


class ConfigurationError(QuoteError):
    status_code = 400
    default_hint = "run nd quotes profile example; fill fields from official provider docs"


def _keys(value: Any, required: set[str], optional: set[str] | None = None) -> None:
    if (
        not isinstance(value, dict)
        or required - value.keys()
        or value.keys() - (required | (optional or set()))
    ):
        raise ConfigurationError("invalid profile shape or unknown keys")


def _https(url: str) -> str:
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.fragment
    ):
        raise ConfigurationError("profile URLs must use HTTPS without credentials or fragments")
    return parsed.netloc.lower()


def validate_profile(p: Any) -> dict:
    try:
        return _validate_profile(p)
    except ConfigurationError:
        raise
    except (TypeError, ValueError, KeyError, AttributeError, OverflowError):
        raise ConfigurationError("invalid profile field types") from None


def _validate_profile(p: Any) -> dict:
    _keys(
        p,
        {
            "provider_name",
            "base_url",
            "quote_path_template",
            "method",
            "symbol_format",
            "exchange_default",
            "batch",
            "auth",
            "mapping",
            "timestamp_format",
            "freshness_label",
            "docs_url",
            "rate_limit",
            "errors",
        },
        {"calendar"},
    )
    for key in (
        "provider_name",
        "base_url",
        "quote_path_template",
        "symbol_format",
        "exchange_default",
        "timestamp_format",
        "freshness_label",
        "docs_url",
    ):
        if not isinstance(p[key], str) or not p[key].strip() or "<" in p[key]:
            raise ConfigurationError(f"profile field {key} requires a documented value")
    _https(p["base_url"])
    _https(p["docs_url"])
    base = urlsplit(p["base_url"])
    if base.query or base.path not in ("", "/"):
        raise ConfigurationError("base_url must be an HTTPS origin")
    path = p["quote_path_template"]
    if (
        p["method"] != "GET"
        or not path.startswith("/")
        or path.startswith("//")
        or not re.search(r"\{symbols?\}", path)
    ):
        raise ConfigurationError("GET path requires {symbol} or {symbols}")
    for template, allowed in (
        (path, {"symbol", "symbols"}),
        (p["symbol_format"], {"symbol", "exchange"}),
    ):
        tokens = re.findall(r"\{([^{}]+)\}", template)
        if not tokens or set(tokens) - allowed or "{" in re.sub(r"\{[^{}]+\}", "", template):
            raise ConfigurationError("unsupported template placeholder")
    if "{symbol}" not in p["symbol_format"]:
        raise ConfigurationError("symbol_format requires {symbol}")
    if p["exchange_default"] not in ("NSE", "BSE"):
        raise ConfigurationError("exchange_default must be NSE or BSE")
    _keys(p["batch"], {"style", "param"})
    if p["batch"]["style"] not in ("comma", "repeated", "single"):
        raise ConfigurationError("batch style must be comma, repeated or single")
    if not isinstance(p["batch"]["param"], str) or not re.fullmatch(
        r"[A-Za-z0-9_-]+", p["batch"]["param"]
    ):
        raise ConfigurationError("invalid batch parameter")
    _keys(p["auth"], {"kind", "name", "value_env"})
    a = p["auth"]
    if (
        a["kind"] not in ("header", "query", "bearer")
        or a["value_env"] not in ("NDR_QUOTES_API_KEY", "NDR_QUOTES_ACCESS_TOKEN")
        or not isinstance(a["name"], str)
        or not re.fullmatch(r"[A-Za-z0-9_-]+", a["name"])
    ):
        raise ConfigurationError("invalid authentication configuration")
    _keys(p["mapping"], set(FIELDS), {"symbol", "list_path"})
    if any(not isinstance(v, str) or not v for v in p["mapping"].values()):
        raise ConfigurationError("mapping paths must be nonempty strings")
    _keys(p["rate_limit"], {"min_interval_s", "max_per_minute"})
    rate = p["rate_limit"]
    if (
        type(rate["max_per_minute"]) is not int
        or rate["max_per_minute"] < 1
        or type(rate["min_interval_s"]) not in (int, float)
        or not 0 <= rate["min_interval_s"] < float("inf")
    ):
        raise ConfigurationError("invalid rate limits")
    _keys(p["errors"], {"token_expired_status", "token_expired_marker"})
    if type(p["errors"]["token_expired_status"]) is not int or not isinstance(
        p["errors"]["token_expired_marker"], str
    ):
        raise ConfigurationError("invalid token-expiry mapping")
    if "live" in p["freshness_label"].lower():
        raise ConfigurationError(
            "use documented freshness wording without Live until adapter review"
        )
    if not isinstance(p.get("calendar", []), list):
        raise ConfigurationError("calendar must be a list of dated sessions")
    for session in p.get("calendar", []):
        _keys(session, {"exchange", "opens_at", "closes_at"})
        if session["exchange"] not in ("NSE", "BSE"):
            raise ConfigurationError("invalid calendar exchange")
        try:
            start, end = (datetime.fromisoformat(session[k]) for k in ("opens_at", "closes_at"))
        except (ValueError, TypeError) as exc:
            raise ConfigurationError("calendar requires ordered, timezone-aware sessions") from exc
        if start.tzinfo is None or end.tzinfo is None or start >= end:
            raise ConfigurationError("calendar requires ordered, timezone-aware sessions")
    return cast(dict, p)


def profile_path() -> Path:
    return Path(
        os.environ.get("NDR_QUOTES_PROFILE")
        or str(
            Path(os.environ.get("LOCALAPPDATA", str(Path.home())))
            / "NiveshDristi"
            / "quotes_profile.json"
        )
    )


def load_profile(path: Path) -> dict:
    try:
        if path.resolve().is_relative_to(Path(__file__).resolve().parents[3]):
            raise ConfigurationError("profile must be outside the repository")
        return validate_profile(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        raise ConfigurationError("cannot read a valid quote profile") from None


def example_profile() -> dict:
    return {
        "provider_name": "<FROM_PROVIDER_DOCS>",
        "base_url": "https://<FROM_PROVIDER_DOCS>",
        "quote_path_template": "/<FROM_PROVIDER_DOCS>/{symbols}",
        "method": "GET",
        "symbol_format": "{exchange}:{symbol}",
        "exchange_default": "NSE",
        "batch": {"style": "comma", "param": "symbols"},
        "auth": {
            "kind": "header",
            "name": "<FROM_PROVIDER_DOCS>",
            "value_env": "NDR_QUOTES_API_KEY",
        },
        "mapping": {k: f"<FROM_PROVIDER_DOCS:{k}>" for k in FIELDS},
        "timestamp_format": "iso8601",
        "freshness_label": "freshness unverified",
        "docs_url": "https://<FROM_PROVIDER_DOCS>",
        "rate_limit": {"min_interval_s": 1, "max_per_minute": 30},
        "errors": {"token_expired_status": 401, "token_expired_marker": ""},
        "calendar": [],
    }


@dataclass(frozen=True)
class ValidatedRequest:
    url: str = field(repr=False)
    headers: dict[str, str] = field(repr=False)
    allowed_host: str

    def validate(self) -> None:
        if _https(self.url) != self.allowed_host:
            raise ConfigurationError("request host differs from profile allowlist")


class _Redirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, host: str):
        self.host = host

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if _https(newurl) != self.host:
            raise UpstreamError("redirect host rejected")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def transport(request: ValidatedRequest) -> tuple[int, dict, bytes]:
    request.validate()
    opener = urllib.request.build_opener(_Redirect(request.allowed_host))
    req = urllib.request.Request(request.url, headers=request.headers, method="GET")
    try:
        response = opener.open(req, timeout=15)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        body = response.read(CAP + 1)
        if len(body) > CAP:
            raise UpstreamError("quote response exceeds 1 MB")
        return response.code, dict(response.headers), body


def _path(data: Any, path: str) -> Any:
    parts = path.lstrip("/").split("/") if path.startswith("/") else path.split(".")
    for part in parts:
        part = part.replace("~1", "/").replace("~0", "~")
        data = data[int(part)] if isinstance(data, list) else data[part]
    return data


class HttpQuoteProvider:
    """Profiles contain documented field paths, never credential values."""

    freshness_is_realtime_documented = False

    def __init__(
        self,
        profile: dict,
        *,
        sender: Callable = transport,
        clock: Callable = time.monotonic,
        now: Callable = lambda: datetime.now(UTC),
    ):
        self.profile = validate_profile(profile)
        self.name = profile["provider_name"]
        self.sender, self.clock, self.now = sender, clock, now
        self.host = _https(profile["base_url"])
        self.limiter = QuoteRateLimiter(profile["rate_limit"]["max_per_minute"], clock=clock)
        self.last_request: float | None = None

    def _secret(self) -> str:
        value = os.environ.get(self.profile["auth"]["value_env"], "")
        if not value and os.environ.get("NDR_QUOTES_TOKEN_FILE"):
            path = Path(os.environ["NDR_QUOTES_TOKEN_FILE"])
            if path.resolve().is_relative_to(Path(__file__).resolve().parents[3]):
                raise ConfigurationError("token file must be outside the repository")
            try:
                value = path.read_text(encoding="utf-8").strip()
            except (OSError, UnicodeError):
                raise AuthError("cannot read the external token file") from None
        if not value or "\n" in value or "\r" in value:
            raise AuthError("quote credential is missing or invalid")
        return value

    def get_quotes(self, symbols: Sequence[str], exchange: str) -> list[Quote]:
        symbols = validate_symbols(list(symbols))
        if exchange not in ("NSE", "BSE"):
            raise ConfigurationError("unsupported quote exchange")
        secret = self._secret()
        safe = Redactor([secret])
        try:
            groups = (
                [[s] for s in symbols] if self.profile["batch"]["style"] == "single" else [symbols]
            )
            result = []
            for group in groups:
                result.extend(self._fetch(group, exchange, secret))
        except QuoteError as exc:
            raise exc.sanitized(safe) from None
        except Exception as exc:
            raise UpstreamError(safe.redact_text(str(exc))) from None
        else:
            return result

    def _fetch(self, symbols: list[str], exchange: str, secret: str) -> list[Quote]:
        p = self.profile
        stamp = self.clock()
        interval = p["rate_limit"]["min_interval_s"]
        if self.last_request is not None and stamp - self.last_request < interval:
            raise RateLimitedError(retry_after=interval - (stamp - self.last_request))
        self.limiter.check()
        self.last_request = stamp
        formatted = [p["symbol_format"].format(symbol=s, exchange=exchange) for s in symbols]
        encoded = ",".join(quote(s, safe="") for s in formatted)
        path = p["quote_path_template"].replace("{symbols}", encoded).replace("{symbol}", encoded)
        params: list[tuple[str, str]] = []
        if p["batch"]["style"] == "repeated":
            params.extend((p["batch"]["param"], s) for s in formatted)
        headers = {"User-Agent": "NiveshDristi-quotes/0.1", "Accept": "application/json"}
        auth = p["auth"]
        if auth["kind"] == "query":
            params.append((auth["name"], secret))
        else:
            headers[auth["name"]] = ("Bearer " if auth["kind"] == "bearer" else "") + secret
        url = p["base_url"].rstrip("/") + path
        if params:
            url += ("&" if "?" in url else "?") + urlencode(params)
        request = ValidatedRequest(url, headers, self.host)
        request.validate()
        status, response_headers, body = self.sender(request)
        if len(body) > CAP:
            raise UpstreamError("quote response exceeds 1 MB")
        text = body.decode("utf-8")
        errors = p["errors"]
        if (
            status == errors["token_expired_status"]
            and errors["token_expired_marker"]
            and errors["token_expired_marker"] in text
        ):
            raise TokenExpiredError(text)
        if status in (401, 403):
            raise AuthError(text)
        if status == 429:
            raise RateLimitedError(
                "provider rate limited", retry_after=float(response_headers.get("Retry-After", 1))
            )
        if status == 404:
            raise UnknownSymbolError("provider did not recognize the symbol")
        if status != 200:
            raise UpstreamError(text)
        data = json.loads(text)
        mapping = p["mapping"]
        rows = _path(data, mapping["list_path"]) if "list_path" in mapping else [data]
        if not isinstance(rows, list) or len(rows) != len(symbols):
            raise UpstreamError("response quote count does not match request")
        if len(symbols) > 1 and "symbol" not in mapping:
            raise UpstreamError("batch response requires symbol mapping")
        indexed = (
            {_path(row, mapping["symbol"]): row for row in rows} if "symbol" in mapping else {}
        )
        result = []
        for symbol, provider_symbol in zip(symbols, formatted, strict=True):
            row = indexed[provider_symbol] if indexed else rows[0]
            values = {key: _path(row, mapping[key]) for key in FIELDS}
            if any(v is None or isinstance(v, bool) for v in values.values()):
                raise UpstreamError("required quote field is missing or null")
            raw_time = values.pop("exchange_timestamp")
            fmt = p["timestamp_format"]
            timestamp = (
                datetime.fromisoformat(raw_time.replace("Z", "+00:00"))
                if fmt == "iso8601"
                else datetime.strptime(raw_time, fmt)
            )
            if timestamp.tzinfo is None:
                raise UpstreamError("exchange timestamp must include timezone")
            numbers: dict[str, Any] = {key: float(value) for key, value in values.items()}
            if not numbers["volume"].is_integer():
                raise UpstreamError("volume must be an integer")
            numbers["volume"] = int(numbers["volume"])
            result.append(
                Quote(
                    symbol=symbol,
                    exchange=exchange,
                    **numbers,
                    exchange_timestamp=timestamp,
                    fetched_at=self.now(),
                    source=self.name,
                    freshness_label=p["freshness_label"],
                )
            )
        return result

    def is_market_open(self, exchange: str, at: datetime) -> bool:
        return any(
            s["exchange"] == exchange
            and datetime.fromisoformat(s["opens_at"]) <= at < datetime.fromisoformat(s["closes_at"])
            for s in self.profile.get("calendar", [])
        )
