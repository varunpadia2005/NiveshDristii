"""Typed quote-provider errors with safe JSON representation."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from niveshdristi.quotes.redaction import Redactor


class QuoteError(Exception):
    status_code = 502
    default_hint = "retry later or contact the configured quote provider"

    def __init__(self, message: str, hint: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.hint = hint or self.default_hint

    def to_payload(self, redactor: Redactor | None = None) -> dict[str, str | int | float]:
        from niveshdristi.quotes.redaction import Redactor

        safe = redactor or Redactor.from_environment()
        return {
            "error": safe.redact_text(self.message),
            "hint": safe.redact_text(self.hint),
            "status": self.status_code,
        }

    def sanitized(self, redactor: Redactor | None = None) -> QuoteError:
        """Return the same typed failure with every user-facing field scrubbed."""
        payload = self.to_payload(redactor)
        if isinstance(self, RateLimitedError):
            return RateLimitedError(
                str(payload["error"]), str(payload["hint"]), self.retry_after,
            )
        return type(self)(str(payload["error"]), str(payload["hint"]))


class AuthError(QuoteError):
    status_code = 401
    default_hint = "check provider credentials without sharing their values"


class TokenExpiredError(AuthError):
    default_hint = "refresh the provider token using its documented auth flow"


class RateLimitedError(QuoteError):
    status_code = 429
    default_hint = "wait before retrying"

    def __init__(self, message: str = "quote request rate limit exceeded",
                 hint: str | None = None, retry_after: float = 1.0) -> None:
        super().__init__(message, hint)
        self.retry_after = max(0.0, retry_after)

    def to_payload(self, redactor: Redactor | None = None) -> dict[str, str | int | float]:
        result = super().to_payload(redactor)
        result["retry_after"] = self.retry_after
        return result


class UnknownSymbolError(QuoteError):
    status_code = 404
    default_hint = "check the symbol against the configured exchange instrument list"


class UpstreamError(QuoteError):
    status_code = 502


class SymbolValidationError(QuoteError):
    status_code = 400
    default_hint = "use 1 to 50 NSE/BSE ticker symbols containing letters, digits, & or -"


class NoProviderConfiguredError(QuoteError):
    status_code = 503
    default_hint = "a real quote provider adapter has not been configured"
