"""Display-only quotes/history may not enter financial calculation packages."""

import ast
from pathlib import Path


def test_quotes_and_explore_boundary():
    root = Path(__file__).resolve().parents[1] / "src/niveshdristi"
    files = []
    for name in ("engine", "paper", "signals", "backtest", "core"):
        files.extend((root / name).rglob("*.py"))
    files.extend((root / "services").glob("fund*.py"))
    assert files
    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            modules = []
            if isinstance(node, ast.ImportFrom):
                modules = [node.module or ""]
            elif isinstance(node, ast.Import):
                modules = [alias.name for alias in node.names]
            assert not any(
                m.startswith(("niveshdristi.quotes", "niveshdristi.explore")) for m in modules
            ), str(path)
