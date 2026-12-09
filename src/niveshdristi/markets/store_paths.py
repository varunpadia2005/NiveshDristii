"""Paths shared by read-only market-data consumers."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def explore_store_dir() -> Path:
    configured = os.environ.get("NDR_EXPLORE_DIR")
    if configured:
        return Path(configured)
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA")
        if local:
            return Path(local) / "NiveshDristi" / "explore"
    return Path.home() / ".local" / "share" / "niveshdristi" / "explore"
