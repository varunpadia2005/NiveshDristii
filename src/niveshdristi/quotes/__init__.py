"""Provider-neutral quote types and deterministic service seams.

Quotes are display-only market data. They are deliberately separate from
fund, ledger, signal, paper and backtest code.
"""

from niveshdristi.quotes.auth import credential_status
from niveshdristi.quotes.errors import (
    AuthError,
    NoProviderConfiguredError,
    QuoteError,
    RateLimitedError,
    SymbolValidationError,
    TokenExpiredError,
    UnknownSymbolError,
    UpstreamError,
)
from niveshdristi.quotes.models import Quote, validate_symbols
from niveshdristi.quotes.provider import FakeQuoteProvider, QuoteProvider
from niveshdristi.quotes.redaction import Redactor
from niveshdristi.quotes.registry import QuoteProviderRegistry, provider_registry
from niveshdristi.quotes.service import QuoteService

__all__ = [
    "AuthError", "FakeQuoteProvider", "NoProviderConfiguredError", "Quote",
    "QuoteError", "QuoteProvider", "QuoteProviderRegistry", "QuoteService",
    "RateLimitedError", "Redactor", "SymbolValidationError",
    "TokenExpiredError", "UnknownSymbolError", "UpstreamError",
    "credential_status", "provider_registry", "validate_symbols",
]
