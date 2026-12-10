"""Quotes CLI uses synthetic data by default and never displays credentials."""

from __future__ import annotations

import json

from typer.testing import CliRunner

from niveshdristi.cli.main import app


def test_quotes_get_uses_labeled_fake_provider():
    result = CliRunner().invoke(app, ["--json", "quotes", "get", "TEST"])
    assert result.exit_code == 0, result.output
    payload = json.loads(result.output)
    assert payload["provider"] == "fake"
    assert payload["quotes"][0]["freshness_label"].startswith("SYNTHETIC")
    assert payload["real_provider_configured"] is False


def test_quotes_status_reports_credential_presence_without_values():
    secret = "test-only-placeholder-credential"
    result = CliRunner().invoke(
        app, ["--json", "quotes", "status"],
        env={"NDR_QUOTES_API_KEY": secret,
             "NDR_QUOTES_ACCESS_TOKEN": "another-test-placeholder"},
    )
    assert result.exit_code == 0, result.output
    payload = json.loads(result.output)
    assert payload["api_key_set"] is True
    assert payload["access_token_set"] is True
    assert secret not in result.output
    assert "another-test-placeholder" not in result.output
    assert payload["token_age"] == "unknown"
