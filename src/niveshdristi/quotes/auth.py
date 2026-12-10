"""Credential-presence status without reading or exposing credential values."""

from __future__ import annotations

import os
import time
from collections.abc import Mapping


def credential_status(environ: Mapping[str, str] | None = None) -> dict[str, object]:
    env = environ if environ is not None else os.environ
    token_file = env.get("NDR_QUOTES_TOKEN_FILE", "")
    token_age = "unknown"
    if token_file:
        try:
            token_age = f"{max(0, int(time.time() - os.stat(token_file).st_mtime))} seconds"
        except OSError:
            token_age = "unknown"
    return {
        "api_key_set": bool(env.get("NDR_QUOTES_API_KEY")),
        "access_token_set": bool(env.get("NDR_QUOTES_ACCESS_TOKEN")),
        "token_file_set": bool(token_file),
        "token_age": token_age,
    }
