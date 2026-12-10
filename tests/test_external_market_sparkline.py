from datetime import datetime

import pandas as pd

from niveshdristi.explore.bulk import fetch_bulk
from niveshdristi.services.external_store import screen_stocks


class FakeTicker:
    info = {"marketCap": 100, "sector": "Example"}

    def history(self, **_kwargs):
        return pd.DataFrame(
            {"Open": [1, 2, 3], "High": [2, 3, 4], "Low": [1, 2, 3],
             "Close": [1, 2, 3], "Volume": [10, 20, 30]},
            index=[datetime(2026, 1, day) for day in (1, 2, 3)],
        )


def test_screener_sparkline_uses_only_stored_closes(tmp_path):
    report = fetch_bulk(["AAA"], tmp_path, fetcher=lambda *_: FakeTicker(),
                        sleep=lambda _: None)
    assert report["ok"] == 1
    row = screen_stocks(tmp_path)["rows"][0]
    assert row["sparkline"] == [1.0, 2.0, 3.0]
