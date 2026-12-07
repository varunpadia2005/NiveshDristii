"""Quotes must stay outside fund, ledger, engine and signal paths."""

from __future__ import annotations

import ast
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FORBIDDEN = (
    "src/niveshdristi/engine",
    "src/niveshdristi/paper",
    "src/niveshdristi/signals",
    "src/niveshdristi/backtest",
)


def find_quote_imports(paths: list[Path], repo: Path) -> list[str]:
    offenders: list[str] = []
    for root in paths:
        files = root.rglob("*.py") if root.is_dir() else (root,)
        for path in files:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    names = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom):
                    names = [node.module or ""]
                else:
                    continue
                if any(name == "niveshdristi.quotes" or
                       name.startswith("niveshdristi.quotes.") for name in names):
                    offenders.append(f"{path.relative_to(repo)}:{node.lineno}")
    return offenders


def test_fund_ledger_engine_paper_signals_backtest_do_not_import_quotes():
    paths = [REPO / rel for rel in FORBIDDEN]
    paths.extend((REPO / "src/niveshdristi/services").glob("fund*.py"))
    offenders = find_quote_imports(paths, REPO)
    assert offenders == [], f"quote imports crossed into fund paths: {offenders}"


def test_import_scan_detects_a_quote_import_in_tmp_path(tmp_path):
    source = tmp_path / "sample.py"
    source.write_text("from niveshdristi.quotes import Quote\n", encoding="utf-8")
    assert find_quote_imports([source], tmp_path) == ["sample.py:1"]
