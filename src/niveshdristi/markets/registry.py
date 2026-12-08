"""MarketProfile registry — maps market_id to MarketProfile."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import time
from typing import TYPE_CHECKING


@dataclass(frozen=True, slots=True)
class SessionTimes:
    """Trading session times (in market timezone)."""
    pre_open: time | None = None
    open: time = time(9, 15)
    close: time = time(15, 30)
    post_close: time | None = None


@dataclass(frozen=True, slots=True)
class SettlementConfig:
    """Settlement configuration."""
    cycle: str = "T+1"  # e.g., "T+1", "T+2"
    days: int = 1


@dataclass(frozen=True, slots=True)
class PriceLimitConfig:
    """Price limit / circuit breaker configuration."""
    enabled: bool = True
    default_bands: tuple[float, ...] = (0.02, 0.05, 0.10, 0.20)  # 2%, 5%, 10%, 20%
    index_bands: tuple[float, ...] = (0.10, 0.15, 0.20)  # For index


@dataclass(frozen=True, slots=True)
class CostModel:
    """Transaction cost model (all values as fractions, e.g., 0.001 = 10 bps)."""
    # Brokerage
    brokerage_per_order: float = 0.0  # Fixed fee per order (in currency units)
    brokerage_pct: float = 0.0  # Percentage of notional
    brokerage_min: float = 0.0
    brokerage_max: float = float("inf")

    # Regulatory / exchange
    stt_pct: float = 0.0  # Securities Transaction Tax (on sell side for delivery)
    exchange_charges_pct: float = 0.0
    sebi_fees_pct: float = 0.0
    stamp_duty_pct: float = 0.0  # On buy side
    gst_pct: float = 0.0  # On brokerage + exchange charges

    # Slippage / market impact
    slippage_bps: float = 0.0  # Base slippage in basis points

    # Depository
    dp_charge_per_scrip: float = 0.0  # Per scrip on sell (in currency units)

    def total_round_trip_bps(self, notional: float = 1_00_000) -> float:
        """Estimate total round-trip cost in basis points for a given notional."""
        # Buy costs
        buy_cost = (
            self.brokerage_per_order
            + notional * self.brokerage_pct
            + notional * self.exchange_charges_pct
            + notional * self.sebi_fees_pct
            + notional * self.stamp_duty_pct
        )
        # Sell costs
        sell_cost = (
            self.brokerage_per_order
            + notional * self.brokerage_pct
            + notional * self.exchange_charges_pct
            + notional * self.sebi_fees_pct
            + notional * self.stt_pct
        )
        # GST on brokerage + exchange charges
        gst_base = (
            notional * (self.brokerage_pct + self.exchange_charges_pct) * 2
            + self.brokerage_per_order * 2
        )
        gst = gst_base * self.gst_pct
        total = (
            buy_cost
            + sell_cost
            + gst
            + self.dp_charge_per_scrip
            + notional * self.slippage_bps / 10_000
        )
        return (total / notional) * 10_000


@dataclass(frozen=True, slots=True)
class TaxModel:
    """Capital gains tax model (optional, can be None for tax-free accounts)."""
    enabled: bool = True
    short_term_threshold_days: int = 365
    short_term_rate: float = 0.20  # 20%
    long_term_rate: float = 0.125  # 12.5%
    long_term_exemption: float = 1_25_000  # Annual exemption (in currency units)
    loss_setoff_years: int = 8
    # STCG can offset STCG and LTCG; LTCL can only offset LTCG


@dataclass(frozen=True, slots=True)
class MarketProfile:
    """
    Complete market definition — the single source of truth for all market-specific rules.

    Adding a new market = adding one MarketProfile + one data adapter + one cost model.
    NO market-specific logic should exist in core/ or engine/.
    """

    market_id: str  # e.g., "IN_NSE", "US_NYSE"
    name: str  # Human-readable name
    timezone: str  # IANA timezone (e.g., "Asia/Kolkata", "America/New_York")
    currency: str  # ISO 4217 (e.g., "INR", "USD")
    session: SessionTimes = field(default_factory=SessionTimes)
    settlement: SettlementConfig = field(default_factory=SettlementConfig)
    price_limits: PriceLimitConfig = field(default_factory=PriceLimitConfig)
    cost_model: CostModel = field(default_factory=CostModel)
    tax_model: TaxModel | None = None

    # Shorting rules
    # P8-S4 (NEW, additions only): display formatting owned by the profile.
    # digit_grouping: "indian" (3-2-2: 1234567.89 -> 12,34,567.89) or
    # "western" (3-3-3). compact_units: (suffix, divisor) pairs, largest
    # first; used by services formatting, never hard-coded in ui/.
    digit_grouping: str = "western"
    compact_units: tuple = (
        ("billion", 1_000_000_000),
        ("million", 1_000_000),
        ("thousand", 1_000),
    )
    shorting_allowed: bool = False  # Cash segment shorting
    intraday_shorting_allowed: bool = True  # Intraday only

    # Calendar & holidays (loaded from YAML)
    calendar_path: str | None = None  # Path to holidays YAML

    # Universe & benchmark
    default_universe: str = "default"  # Key in universes/
    benchmark_symbol: str = ""  # e.g., "^NSEI", "^GSPC"
    benchmark_is_total_return: bool = True  # Prefer TRI over price index
    # Volatility-index symbol for regime models; resolved per market by ROLE.
    volatility_index_symbol: str = ""  # UNVERIFIED until probed live per market

    # Sector taxonomy (loaded from YAML)
    sector_taxonomy_path: str | None = None

    # Exclusion lists (loaded from YAML)
    asm_gsm_path: str | None = None  # Surveillance lists
    fno_ban_path: str | None = None  # F&O ban list

    # Minimum filters
    min_price: float = 1.0
    min_market_cap: float = 0.0
    min_adv_crores: float = 0.0  # Average daily volume in crores

    # Data provider suffix mapping (provider-specific, NOT in core)
    # e.g., {"yfinance": ".NS", "nse": ""}
    provider_suffixes: dict[str, str] = field(default_factory=dict)
    exchange_suffixes: dict[str, str] = field(default_factory=dict)
    exchange_aliases: dict[str, str] = field(default_factory=dict)
    default_exchange: str = ""
    index_symbols: tuple[str, ...] = ()

    def __post_init__(self):
        if not self.market_id:
            raise ValueError("market_id is required")
        if not self.timezone:
            raise ValueError("timezone is required")
        if not self.currency:
            raise ValueError("currency is required")


class MarketRegistry:
    """Registry of all known market profiles."""

    def __init__(self):
        self._profiles: dict[str, MarketProfile] = {}

    def register(self, profile: MarketProfile) -> None:
        if profile.market_id in self._profiles:
            raise ValueError(f"Market profile already registered: {profile.market_id}")
        self._profiles[profile.market_id] = profile

    def get(self, market_id: str) -> MarketProfile:
        if market_id not in self._profiles:
            available = list(self._profiles.keys())
            raise KeyError(f"Unknown market_id: {market_id}. Available: {available}")
        return self._profiles[market_id]

    def __contains__(self, market_id: str) -> bool:
        return market_id in self._profiles

    def list_markets(self) -> list[str]:
        return list(self._profiles.keys())

    def profiles(self) -> list[MarketProfile]:
        return list(self._profiles.values())


# Global registry instance
_REGISTRY = MarketRegistry()


def get_registry() -> MarketRegistry:
    return _REGISTRY


def register_market(profile: MarketProfile) -> None:
    _REGISTRY.register(profile)


# Plain-currency conversion: 1 crore = 10,000,000 currency units. Defined
# HERE (markets/ side) so neutral code never sees crore-suffixed values.
CRORE: float = 10_000_000.0


if TYPE_CHECKING:
    from niveshdristi.core.market_rules import MarketRules


def to_rules(profile: MarketProfile) -> MarketRules:
    """Convert a MarketProfile into the neutral core MarketRules view (NEW).

    Conversions performed here, on the markets/ side:
      - CostModel.stt_pct (sell-side delivery fraction) maps to BOTH
        stt_delivery_sell and stt_delivery_buy (profile carries one value;
        the YAML records them equal — see units audit in docs/PROGRESS.md).
      - min_adv_crores -> min_adv in plain currency units (x CRORE).
    """
    from niveshdristi.core.market_rules import (
        ExclusionList,
        MarketRules,
        PriceLimitRule,
        RateSchedule,
        TaxSchedule,
    )

    cm = profile.cost_model
    rates = RateSchedule(
        brokerage_per_order=cm.brokerage_per_order,
        stt_delivery_buy=cm.stt_pct,
        stt_delivery_sell=cm.stt_pct,
        exchange_fee=cm.exchange_charges_pct,
        regulator_fee=cm.sebi_fees_pct,
        stamp_duty_buy=cm.stamp_duty_pct,
        gst_on_fees=cm.gst_pct,
        dp_charge_per_scrip=cm.dp_charge_per_scrip,
        slippage_base_bps=cm.slippage_bps,
        verified=False,  # every rate carries # VERIFY in the source YAML
    )
    tax = None
    if profile.tax_model is not None:
        tm = profile.tax_model
        tax = TaxSchedule(
            enabled=tm.enabled,
            holding_period_months=12,  # UNVERIFIED assumption (12m threshold)
            short_term_threshold_days=tm.short_term_threshold_days,
            short_term_rate=tm.short_term_rate,
            long_term_rate=tm.long_term_rate,
            long_term_exemption=tm.long_term_exemption,
            loss_setoff_years=tm.loss_setoff_years,
            verified=False,
        )
    return MarketRules(
        market_id=profile.market_id,
        shorting_allowed=profile.shorting_allowed,
        min_price=profile.min_price,
        min_adv=profile.min_adv_crores * CRORE,
        settlement_days=profile.settlement.days,
        rates=rates,
        tax=tax,
        price_limits=PriceLimitRule(
            enabled=profile.price_limits.enabled,
            bands=tuple(profile.price_limits.default_bands),
        ),
        exclusions=ExclusionList(symbols=frozenset(), source="none-loaded-yet"),
    )
