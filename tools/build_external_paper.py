"""Build a paper-only fund from previously stored external daily prices.

No network fetch occurs. The input store and output fund base must be explicit.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import polars as pl  # noqa: E402

from niveshdristi.alpha.quant.momentum import TimeSeriesMomentum  # noqa: E402
from niveshdristi.core.limitations import DataLimitations  # noqa: E402
from niveshdristi.engine.advance import ModelBundle, RebalanceSchedule  # noqa: E402
from niveshdristi.markets import IN_NSE_PROFILE  # noqa: E402
from niveshdristi.markets.registry import to_rules  # noqa: E402
from niveshdristi.paper.composition import record_composition  # noqa: E402
from niveshdristi.paper.fund import create_fund, tick  # noqa: E402
from niveshdristi.portfolio.risk_gates import GateLimits  # noqa: E402


def load_stored_frames(store: Path, symbols: list[str]) -> dict[str, pl.DataFrame]:
    """Require complete, positive OHLCV rows for every requested symbol."""
    frames: dict[str, pl.DataFrame] = {}
    for symbol in symbols:
        if not symbol or not all(c.isupper() or c.isdigit() or c in "&-" for c in symbol):
            raise ValueError(f"invalid symbol: {symbol!r}")
        path = store / f"{symbol}.csv"
        if not path.is_file():
            raise ValueError(f"no stored daily history for {symbol}: {path}")
        frame = pl.read_csv(path)
        required = {"date", "open", "high", "low", "close", "volume"}
        if not required.issubset(frame.columns):
            raise ValueError(f"missing OHLCV columns: {path}")
        frame = frame.sort("date")
        if frame.height < 126:
            raise ValueError(f"insufficient history for {symbol}: {frame.height} rows; need 126")
        for column in ("open", "high", "low", "close", "volume"):
            if frame[column].null_count() or (frame[column] <= 0).any():
                raise ValueError(f"missing or nonpositive {column} in {path}")
        frames[symbol] = frame.with_columns(
            pl.col("close").alias("adj_close"),
            pl.col("high").alias("adj_high"),
            pl.col("low").alias("adj_low"),
        )
    return frames


def build(store: Path, base: Path, fund_id: str, capital: float,
          symbols: list[str]) -> dict:
    if capital <= 0 or not symbols or fund_id == "demo_synthetic":
        raise ValueError("positive capital, symbols, and a non-demo fund ID are required")
    if base.resolve() == store.resolve() or base.resolve().is_relative_to(store.resolve()):
        raise ValueError("fund base must be separate from the external price store")
    frames = load_stored_frames(store, symbols)
    common = set.intersection(*(set(frame["date"].to_list()) for frame in frames.values()))
    sessions = sorted(common)
    if len(sessions) < 126:
        raise ValueError(f"insufficient common sessions: {len(sessions)}; need 126")
    models = ModelBundle([TimeSeriesMomentum()])
    limits = GateLimits()
    rebalance = RebalanceSchedule()
    rules = to_rules(IN_NSE_PROFILE)
    created = date.fromisoformat(sessions[-9])
    limitations = DataLimitations(CODES=frozenset({
        "corporate_actions_unavailable", "rates_unverified",
        "approximate_universe", "survivorship_universe",
        "no_pit_fundamentals", "benchmark_not_tri",
    }))
    ledger = create_fund(
        fund_id, base=base, created=created, config_digest="external-yahoo-stored",
        rules=rules, limitations=limitations, rates_verified=False,
        initial_cash=capital, universe=symbols,
        composition=record_composition(models, limits, rebalance),
    )
    outcomes = []
    for day in sessions[-8:]:
        outcome = tick(
            fund_id, base=base, fetch_bars=lambda _symbols, _day: frames,
            clock_now=date.fromisoformat(day), models=models, rules=rules,
            limits=limits, rebalance=rebalance, universe=symbols,
        )
        outcomes.append({"session": day, **outcome})
        if outcome["outcome"] == "failure":
            break
    return {"fund_id": fund_id, "ledger": str(ledger), "source":
            "Yahoo Finance via yfinance, unverified, possibly delayed",
            "mode": "paper / simulated",
            "price_basis": "stored unadjusted OHLC copied to model price inputs",
            "sessions": outcomes}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--store", type=Path, required=True)
    parser.add_argument("--fund-base", type=Path, required=True)
    parser.add_argument("--fund-id", required=True)
    parser.add_argument("--capital", type=float, required=True)
    parser.add_argument("--universe", default="nifty50")
    args = parser.parse_args()
    universe_path = args.store / f"universe_{args.universe}.json"
    if not universe_path.is_file():
        parser.exit(2, f"error: no stored universe: {universe_path}; "
                    "run nd data store-yahoo first\n")
    try:
        symbols = json.loads(universe_path.read_text(encoding="utf-8"))["symbols"]
        result = build(args.store, args.fund_base, args.fund_id, args.capital, symbols)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"error: {exc}\n")
    print(json.dumps(result, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
