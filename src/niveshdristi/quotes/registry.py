"""Explicit registry for future real provider adapters."""

from __future__ import annotations

from niveshdristi.quotes.provider import QuoteProvider


class QuoteProviderRegistry:
    def __init__(self) -> None:
        self._provider: QuoteProvider | None = None

    def register(self, provider: QuoteProvider) -> None:
        self._provider = provider

    def unregister(self) -> None:
        self._provider = None

    def get_real(self) -> QuoteProvider | None:
        if self._provider is None:
            from niveshdristi.quotes.http_adapter import (
                HttpQuoteProvider,
                load_profile,
                profile_path,
            )

            path = profile_path()
            import os

            if os.environ.get('NDR_QUOTES_PROFILE') and not path.is_file():
                from niveshdristi.quotes.http_adapter import ConfigurationError

                raise ConfigurationError('configured quote profile file is missing')
            if path.exists():
                self._provider = HttpQuoteProvider(load_profile(path))
        return self._provider

    @property
    def configured(self) -> bool:
        return self.get_real() is not None

    @property
    def name(self) -> str:
        provider = self.get_real()
        return provider.name if provider else "fake"


provider_registry = QuoteProviderRegistry()
