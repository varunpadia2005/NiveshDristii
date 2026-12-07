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
        return self._provider

    @property
    def configured(self) -> bool:
        return self._provider is not None

    @property
    def name(self) -> str:
        return self._provider.name if self._provider else "fake"


provider_registry = QuoteProviderRegistry()
