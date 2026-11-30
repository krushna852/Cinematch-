"""Catalogue import: only unambiguous MovieLens->TMDB links are importable; nothing is invented."""
import csv
import hashlib
import json

from enrichment.catalogue_import import build


def _write(d, name, rows, header):
    with open(d / name, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def _fixture(tmp_path):
    _write(tmp_path, "movies.csv", [
        (1, "Toy Story (1995)", "Animation|Children"), (2, "Blank Link (1990)", "Drama"),
        (3, "Twin A (2002)", "Comedy"), (4, "Twin B (2002)", "Comedy"), (5, "O'Brien, The (1999)", "(no genres listed)")],
        ["movieId", "title", "genres"])
    _write(tmp_path, "links.csv", [(1, "0114709", 862), (2, "0000002", ""), (3, "0000003", 4912), (4, "0000004", 4912), (5, "0000005", 77)],
           ["movieId", "imdbId", "tmdbId"])
    _write(tmp_path, "ratings.csv", [(1, 1, 4.0, 1)], ["userId", "movieId", "rating", "timestamp"])
    _write(tmp_path, "tags.csv", [(1, 1, "pixar", 1)], ["userId", "movieId", "tag", "timestamp"])


def test_blank_and_ambiguous_links_are_never_imported(tmp_path):
    src, out = tmp_path / "src", tmp_path / "out"
    src.mkdir()
    _fixture(src)
    report = build(src, out)
    assert report["movielens_movies"] == 5 and report["importable"] == 2 and report["unmapped"] == 3
    assert report["unmapped_no_tmdb_id"] == 1 and report["unmapped_ambiguous_tmdb_id"] == 2 and report["tmdb_calls_made"] == 0
    sql = (out / "chunk-0001.sql").read_text(encoding="utf-8")
    assert "(862, 1, 'tt0114709', 'Toy Story', 1995)" in sql
    assert "4912" not in sql  # the shared id is not assigned to either film
    assert "'The O''Brien'" in sql  # quoting is escaped, article moved
    reasons = {r["movie_id"]: r["reason"] for r in csv.DictReader(open(out / "unmapped.csv", encoding="utf-8"))}
    assert reasons["2"] == "no_tmdb_id_in_links_csv" and reasons["3"].startswith("tmdb_id_4912_claimed_by_2")


def test_manifest_checksums_match_and_build_is_deterministic(tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    _fixture(src)
    build(src, tmp_path / "a")
    build(src, tmp_path / "b")
    ma = json.loads((tmp_path / "a" / "manifest.json").read_text())
    mb = json.loads((tmp_path / "b" / "manifest.json").read_text())
    assert ma["chunks"] == mb["chunks"]
    for c in ma["chunks"]:
        body = (tmp_path / "a" / c["file"]).read_text(encoding="utf-8")
        assert hashlib.sha256(body.encode("utf-8")).hexdigest() == c["sha256"]
