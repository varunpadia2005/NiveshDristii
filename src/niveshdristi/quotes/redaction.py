"""Credential redaction for errors and JSON payloads."""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from typing import Any
from urllib.parse import quote, quote_plus

_CREDENTIAL_ENV = ("NDR_QUOTES_API_KEY", "NDR_QUOTES_ACCESS_TOKEN")


class Redactor:
    def __init__(self, secrets: list[str] | tuple[str, ...] = ()) -> None:
        variants: set[str] = set()
        for secret in secrets:
            if not secret:
                continue
            variants.add(secret)
            variants.add(quote(secret, safe=""))
            variants.add(quote_plus(secret, safe=""))
        self._variants = tuple(sorted(variants, key=len, reverse=True))

    @classmethod
    def from_environment(cls) -> Redactor:
        return cls([os.environ.get(name, "") for name in _CREDENTIAL_ENV])

    def redact_text(self, value: str) -> str:
        result = value
        for secret in self._variants:
            result = result.replace(secret, "[REDACTED]")
        return result

    def redact_exception(self, error: BaseException) -> RuntimeError:
        return RuntimeError(self.redact_text(str(error)))

    def redact_value(self, value: Any) -> Any:
        if isinstance(value, str):
            return self.redact_text(value)
        if isinstance(value, Mapping):
            return {self.redact_text(str(key)): self.redact_value(item)
                    for key, item in value.items()}
        if isinstance(value, (list, tuple)):
            return [self.redact_value(item) for item in value]
        return value

    def redact_json(self, value: str | Any) -> str:
        if isinstance(value, str):
            return self.redact_text(value)
        return json.dumps(self.redact_value(value), default=str, ensure_ascii=False)
