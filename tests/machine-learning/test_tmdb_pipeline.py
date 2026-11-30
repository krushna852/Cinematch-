import json
from datetime import datetime, timezone

import pytest

from enrichment.tmdb_pipeline import ACK_VALUE, TmdbClient, TmdbFatal, coverage_report, enrich, normalise_movie, read_links

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)


def movie(i, **kw):
    base = {
        "id": i, "title": f"T{i}", "original_title": f"O{i}", "release_date": "1995-03-04", "genres": [{"name": "Drama"}],
        "poster_path": "/abcdefgh12.jpg", "backdrop_path": None, "overview": "x", "vote_average": 7.1, "vote_count": 10,
        "credits": {"cast": [{"name": "A"}], "crew": [{"job": "Director", "name": "D"}]},
        "videos": {"results": [{"site": "YouTube", "type": "Trailer", "key": "k1", "official": True}, {"site": "Vimeo", "type": "Trailer", "key": "no"}]},
        "images": {"posters": [{"file_path": "/zzzzzzzz99.jpg", "iso_639_1": "en"}]},
        "watch/providers": {"results": {"US": {"flatrate": [{"provider_id": 8, "provider_name": "N"}]}}},
    }
    base.update(kw)
    return base


class Fake:
    """script(url, call_number) -> (status, body) or (status, headers, body)."""

    def __init__(self, script):
        self.script, self.calls = script, []

    def __call__(self, url, headers):
        self.calls.append(url)
        assert headers["Authorization"] == "Bearer tok"
        step = self.script(url, len(self.calls))
        hdrs = step[1] if len(step) > 2 else {}
        return step[0], hdrs, json.dumps(step[-1]).encode()


def client(fake, sleeps=None):
    return TmdbClient("tok", transport=fake, sleep=(sleeps.append if sleeps is not None else lambda s: None), base_delay=0.01)


def test_normalise_has_no_invented_fields_and_expiry_under_six_months():
    r = normalise_movie(movie(5, overview=""), NOW)
    assert r["overview"] is None and r["backdrop_path"] is None and r["director"] == "D"
    assert r["trailers"] == [{"site": "YouTube", "key": "k1", "name": None, "official": True}]
    assert r["alt_poster_paths"] == ["/zzzzzzzz99.jpg"]
    assert r["watch_providers"]["US"]["flatrate"][0]["name"] == "N"
    assert (datetime.fromisoformat(r["expires_at"]) - NOW).days < 183


def test_refuses_without_terms_ack(tmp_path, monkeypatch):
    monkeypatch.delenv("TMDB_TERMS_ACK", raising=False)
    f = Fake(lambda u, n: (200, movie(1)))
    with pytest.raises(TmdbFatal):
        enrich([(1, 1)], tmp_path, client(f))
    assert f.calls == []


def test_retry_after_429_then_success_and_5xx_backoff(tmp_path, monkeypatch):
    monkeypatch.setenv("TMDB_TERMS_ACK", ACK_VALUE)
    sleeps = []

    def script(u, n):
        return {1: (429, {"Retry-After": "2"}, {}), 2: (503, {}, {}), 3: (200, movie(1))}[n]

    s = enrich([(1, 1)], tmp_path, client(Fake(script), sleeps), now=lambda: NOW)
    assert s["fetched"] == 1 and 2.0 in sleeps and any(0.005 < x < 1 for x in sleeps)


def test_resumable_skips_done_and_404_but_retries_transient(tmp_path, monkeypatch):
    monkeypatch.setenv("TMDB_TERMS_ACK", ACK_VALUE)
    s1 = enrich([(1, 1), (2, 2)], tmp_path, client(Fake(lambda u, n: (404, {}) if "/movie/2?" in u else (200, movie(1)))), now=lambda: NOW)
    assert (s1["fetched"], s1["failed"]) == (1, 1)
    f2 = Fake(lambda u, n: (200, movie(3)))
    s2 = enrich([(1, 1), (2, 2), (3, 3)], tmp_path, client(f2), now=lambda: NOW)
    assert s2["skipped_already_done"] == 2 and s2["fetched"] == 1 and len(f2.calls) == 1
    # a transient failure is not marked done
    c = client(Fake(lambda u, n: (500, {}, {})))
    c.max_retries = 1
    s3 = enrich([(9, 9)], tmp_path, c, now=lambda: NOW)
    assert s3["failed"] == 1
    f4 = Fake(lambda u, n: (200, movie(9)))
    assert enrich([(9, 9)], tmp_path, client(f4), now=lambda: NOW)["fetched"] == 1


def test_auth_failure_is_fatal_and_year_mismatch_flagged(tmp_path, monkeypatch):
    monkeypatch.setenv("TMDB_TERMS_ACK", ACK_VALUE)
    with pytest.raises(TmdbFatal):
        enrich([(1, 1)], tmp_path / "a", client(Fake(lambda u, n: (401, {}))))
    s = enrich([(1, 1)], tmp_path / "b", client(Fake(lambda u, n: (200, movie(1)))), movielens_years={1: 2010}, now=lambda: NOW)
    assert s["year_mismatches"] == 1


def test_links_duplicates_missing_and_coverage(tmp_path, monkeypatch):
    monkeypatch.setenv("TMDB_TERMS_ACK", ACK_VALUE)
    csv = tmp_path / "links.csv"
    csv.write_text("movieId,imdbId,tmdbId\n1,1,10\n2,2,10\n3,3,\n4,4,11\n", encoding="utf-8")
    pairs, dups, missing = read_links(csv)
    assert pairs == [(1, 10), (4, 11)] and dups == {10: [1, 2]} and missing == 1

    def script(u, n):
        return (200, movie(11, poster_path=None)) if "/11?" in u else (200, movie(10))

    enrich(pairs, tmp_path / "o", client(Fake(script)), now=lambda: NOW)
    rep = coverage_report(tmp_path / "o", 4, dups, missing)
    assert rep["real_poster_coverage"] == 0.5 and rep["visual_fallback_needed"] == 1 and rep["duplicate_tmdb_ids"] == 1
