"""Tiny labelled synthetic instrument masters, no exchange downloads."""

import pytest

from niveshdristi.names.import_file import NamesImportError, import_names, parse_master, preview

NSE = 'SYMBOL,NAME OF COMPANY,SERIES,ISIN NUMBER\nSYNTEST,"Synthetic, कंपनी",EQ,SYNISIN1\n'
BSE = "ScripId,ScripName,ISIN,ScripCode,Group\nSYNBSE,Synthetic BSE,SYNISIN2,999001,A\n"


def test_nse_bse_broker_and_bom():
    assert parse_master("\ufeff" + NSE)[0]["name"] == "Synthetic, कंपनी"
    assert parse_master(BSE)[0]["bse_code"] == "999001"
    broker = (
        "tradingsymbol,name,isin,exchange,segment\nSYNBROKER,Synthetic Broker,SYN3,NSE,EQUITY\n"
    )
    assert parse_master(broker)[0]["ticker"] == "SYNBROKER"


def test_merge_isin_and_bse_only(tmp_path):
    store = tmp_path / "store"
    store.mkdir()
    (store / "company_names.csv").write_text(
        "ticker,name,exchange,isin,source,retrieved_at,bse_code\n"
        "SYNTEST,Synthetic NSE,NSE,SYNISIN2,file,,\n",
        encoding="utf-8",
    )
    source = tmp_path / "synthetic.csv"
    source.write_text(BSE, encoding="utf-8")
    report = import_names(source, store, dry_run=True)
    assert report["merged_by_isin"] == 1
    assert report["rows"][0]["ticker"] == "SYNTEST"
    assert report["rows"][0]["bse_code"] == "999001"
    assert report["conflicts"]
    assert report["source"] == "file"
    assert preview(source)["header"][0] == "ScripId"


@pytest.mark.parametrize("text", ["", "unknown,columns\nx,y", NSE.replace("EQ", "FUT")])
def test_bad_or_non_equity_files(text):
    with pytest.raises(NamesImportError):
        parse_master(text)


def test_duplicates_are_reported(tmp_path):
    path = tmp_path / "synthetic.csv"
    path.write_text(NSE + NSE.splitlines()[1] + "\n", encoding="utf-8")
    report = import_names(path, tmp_path / "store", dry_run=True)
    assert len(report["duplicates"]) == 1


def test_bse_only_import_is_searchable(tmp_path, monkeypatch):
    from niveshdristi.services import names_view

    path = tmp_path / "synthetic.csv"
    path.write_text(BSE, encoding="utf-8")
    store = tmp_path / "names"
    import_names(path, store)
    monkeypatch.setenv("NDR_NAMES_DIR", str(store))
    names_view._cache.clear()
    try:
        result = names_view.search("SYNBSE", 20)
        assert result[0]["ticker"] == "SYNBSE"
        assert result[0]["exchange"] == "BSE"
    finally:
        names_view._cache.clear()
